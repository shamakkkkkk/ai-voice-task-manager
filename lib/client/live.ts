// A live conversation with Gemini over WebRTC: the microphone goes straight to Google, the voice comes straight back,
// and a data channel carries transcripts and function calls. Our server is only asked for a token.
import { toolActions, toolResult } from '../live/tools.ts';
import type { LiveSession } from '../live/session.ts';
import type { Summary } from '../tasks/plan.ts';
import type { Action } from '../types.ts';
import { api, type Context } from './api.ts';
import { openMeter, type Meter } from './audio.ts';
import { isGoodbye } from './goodbye.ts';
import { closeStream, openMicrophone } from './listen.ts';

const HOST = 'https://generativelanguage.googleapis.com';
const CONNECT_MS = 15_000;
const GOODBYE_MS = 1000;
const LAST_WORD_MS = 600; // after a goodbye has been answered: the last syllable, or a change of mind
const QUIET_MS = 120_000; // hang up when nobody has said anything for two minutes: the free quota is shared
const AUDIBLE = 0.03;

type TalkPhase = 'listening' | 'thinking' | 'speaking';

export interface TalkHandlers {
  onPhase: (phase: TalkPhase) => void;
  onHeard: (text: string) => void;
  onReply: (text: string) => void;
  onActions: (actions: Action[]) => Summary;
  /** `failed`: Google gave up, for example because the free conversations of the day are used up. */
  onEnd: (reason: 'bye' | 'quiet' | 'lost' | 'failed') => void;
}

export interface Talk {
  stop: () => void;
  level: () => number;
}

export interface LiveEvent {
  event_type?: string;
  status?: string;
  source?: string;
  transcript_id?: string;
  text?: string;
  transcription_type?: string;
  call_id?: string;
  name?: string;
  arguments?: Record<string, unknown>;
  error?: { message?: string };
}

/**
 * Follows the events of a conversation. Kept apart from WebRTC so that it can be tested by itself.
 * Only the start of a transcript says who is talking; its pieces refer to it by id. Final pieces stay, an interim tail is
 * replaced until it is final.
 */
export function followEvents(on: Pick<TalkHandlers, 'onHeard' | 'onReply' | 'onActions'>, send: (event: object) => void) {
  const transcripts = new Map<string, { mine: boolean; text: string }>();
  const done = new Map<string, object>(); // since they spoke last: the model sometimes makes the same call twice
  let working = false;
  let speaking = false;
  let leaving = false;
  let told = '';

  const handle = (e: LiveEvent): void => {
    const id = e.transcript_id ?? '';
    switch (e.event_type) {
      case 'output.transcript.start':
        if (e.source === 'user') {
          done.clear();
          leaving = false;
        }
        transcripts.set(id, { mine: e.source === 'user', text: '' });
        break;
      case 'output.transcript.delta': {
        const transcript = transcripts.get(id);
        if (!transcript) break;
        const text = transcript.text + (e.text ?? '');
        if (e.transcription_type !== 'interim') transcript.text = text;
        (transcript.mine ? on.onHeard : on.onReply)(text.trim());
        break;
      }
      case 'output.transcript.stop': {
        const transcript = transcripts.get(id);
        if (transcript?.mine) leaving = isGoodbye(transcript.text, told);
        else if (transcript) told = transcript.text;
        transcripts.delete(id);
        break;
      }
      case 'output.audio.start':
        speaking = true;
        break;
      case 'output.audio.stop':
      case 'output.interrupted':
        speaking = false;
        break;
      case 'function_call': {
        const actions = toolActions(e.name ?? '', e.arguments ?? {});
        const call = JSON.stringify(actions);
        const result = done.get(call) ?? (actions ? toolResult(on.onActions(actions)) : { error: 'invalid arguments' });
        if (e.name !== 'list_tasks') done.set(call, result);
        send({ event_type: 'function_result', call_id: e.call_id, name: e.name, is_error: !actions, result });
        break;
      }
      case 'interaction.status_update':
        working = e.status === 'in_progress' || e.status === 'requires_action';
        break;
    }
  };
  /** Google is "in progress" from the first word it hears, so that alone does not mean it is thinking. */
  const phase = (): TalkPhase => {
    if (speaking) return 'speaking';
    const talking = [...transcripts.values()].some((t) => t.mine);
    return working && !talking ? 'thinking' : 'listening';
  };
  /** They have said goodbye, and that has been answered. */
  const finished = (): boolean => leaving && !working && !speaking;
  return { handle, phase, finished };
}

/**
 * Google leaves out the name that every address in its answer must have ("a=candidate: 1 udp ..."). Chrome does not mind,
 * but Firefox ignores such addresses and is left with nowhere to connect to.
 */
export function nameCandidates(sdp: string): string {
  let n = 0;
  return sdp.replace(/^a=candidate:(?= )/gm, (start) => `${start}${++n}`);
}

/** Resolves once both sides are connected; throws when that does not work out. */
export async function startLive(context: Context, on: TalkHandlers): Promise<Talk> {
  // The microphone first: when it is refused, no session is opened for nothing.
  const microphone = await openMicrophone();
  let session: LiveSession;
  try {
    session = await api.live(context);
  } catch (err) {
    closeStream(microphone);
    throw err;
  }

  const audio = new Audio();
  audio.autoplay = true;
  const mine = openMeter(microphone);
  let theirs: Meter | null = null;
  let peer: RTCPeerConnection | null = null;
  let channel: RTCDataChannel | null = null;
  let over = false;
  let moving = false; // the server asked to reconnect
  let lastSound = performance.now();
  let lastBusy = lastSound;
  let lastPhase: TalkPhase | null = null;

  const events = followEvents(on, (event) => channel?.readyState === 'open' && channel.send(JSON.stringify(event)));

  const stop = () => {
    if (over) return;
    over = true;
    clearInterval(watch);
    const last = peer;
    if (channel?.readyState === 'open') {
      // Hanging up at once would swallow this message, and Google would keep a conversation that nobody is having any more.
      channel.send(JSON.stringify({ event_type: 'interaction.complete' }));
      setTimeout(() => last?.close(), GOODBYE_MS);
    } else last?.close();
    closeStream(microphone);
    mine?.close();
    theirs?.close();
    audio.srcObject = null;
  };
  const end = (reason: 'bye' | 'quiet' | 'lost' | 'failed') => {
    if (over) return;
    stop();
    on.onEnd(reason);
  };

  const watch = setInterval(() => {
    const now = performance.now();
    if ((theirs?.level() ?? 0) > AUDIBLE || (mine?.level() ?? 0) > 0.1) lastSound = now;
    const phase = events.phase();
    if (phase !== lastPhase && channel?.readyState === 'open') on.onPhase((lastPhase = phase));
    if (now - lastSound > QUIET_MS) end('quiet');
    if (!events.finished()) lastBusy = now;
    else if (now - lastBusy > LAST_WORD_MS) end('bye');
  }, 150);

  async function connect(): Promise<void> {
    const pc = new RTCPeerConnection();
    peer?.close();
    peer = pc;
    channel = null;
    for (const track of microphone.getAudioTracks()) pc.addTrack(track, microphone);
    pc.addTransceiver('video', { direction: 'recvonly' }); // the handshake expects one
    pc.addEventListener('track', (e) => {
      if (e.track.kind !== 'audio') return;
      const stream = e.streams[0] ?? new MediaStream([e.track]);
      audio.srcObject = stream;
      void audio.play().catch(() => {});
      theirs?.close();
      theirs = openMeter(stream);
    });

    const onGone = () => {
      if (over || peer !== pc) return;
      if (!moving) return end('lost');
      moving = false;
      connect().catch(() => end('lost'));
    };

    // There are two channels called "events": the offer has to contain one, and Google opens another one and talks on that.
    // Answers go to where the last message came from, because browsers do not agree on which of the two opens first.
    const channels: RTCDataChannel[] = [];
    const opened = new Promise<void>((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('timeout')), CONNECT_MS);
      const attach = (dc: RTCDataChannel) => {
        channels.push(dc);
        dc.binaryType = 'arraybuffer';
        const onOpen = () => {
          channel = dc;
          clearTimeout(timer);
          resolve();
        };
        if (dc.readyState === 'open') onOpen();
        else dc.addEventListener('open', onOpen);
        dc.addEventListener('message', ({ data }: MessageEvent<string | ArrayBuffer>) => {
          channel = dc;
          const event = JSON.parse(typeof data === 'string' ? data : new TextDecoder().decode(data)) as LiveEvent;
          if (over) {
            if (event.event_type === 'interaction.completed') pc.close();
          } else if (event.event_type === 'error') {
            console.warn('[live]', event.error?.message);
            end('failed');
          } else {
            if (event.event_type === 'interaction.requires_reconnection') moving = true;
            events.handle(event);
          }
        });
        dc.addEventListener('close', () => {
          if (peer !== pc || !channel) return;
          channel = channels.findLast((c) => c.readyState === 'open') ?? null;
          if (!channel) onGone();
        });
      };
      attach(pc.createDataChannel('events'));
      pc.addEventListener('datachannel', (e) => attach(e.channel));
    });
    opened.catch(() => {}); // reported below, after the handshake
    await pc.setLocalDescription(await pc.createOffer());
    const url = `${HOST}/v1beta/interactions/${encodeURIComponent(session.id)}:webrtc?auth_token=${encodeURIComponent(session.token)}`;
    const response = await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ offer_sdp: pc.localDescription?.sdp }), signal: AbortSignal.timeout(CONNECT_MS) });
    if (!response.ok) throw new Error(`handshake failed with ${response.status}`);
    const { answer_sdp } = (await response.json()) as { answer_sdp: string };
    await pc.setRemoteDescription({ type: 'answer', sdp: nameCandidates(answer_sdp) });
    await opened;

    pc.addEventListener('connectionstatechange', () => pc.connectionState === 'failed' && onGone());
  }

  try {
    await connect();
  } catch (err) {
    stop();
    throw err;
  }
  return { stop, level: () => Math.max(mine?.level() ?? 0, theirs?.level() ?? 0) };
}
