// A small client for the Gemini Interactions API. Plain fetch: one POST does not need an SDK.
//
// The key is on the free tier, so running out of quota is an ordinary day, not an emergency. Every failure is sorted
// into a kind, and the client stops calling for a while when more calls would be pointless. The caller falls back to the
// offline parser either way, so nobody has to wait for a request that cannot succeed.

export type Failure =
  | 'key' // rejected
  | 'region' // Gemini is not offered where this server runs
  | 'quota' // too many requests per minute or per day
  | 'model' // retired or renamed
  | 'busy' // 5xx or no connection
  | 'timeout'
  | 'refused' // stopped by a filter or cut short
  | 'request'; // we sent something it does not accept

export class GeminiError extends Error {
  readonly kind: Failure;
  readonly retryAfter: number; // seconds, 0 when unknown

  constructor(kind: Failure, message: string, retryAfter = 0) {
    super(message);
    this.name = 'GeminiError';
    this.kind = kind;
    this.retryAfter = retryAfter;
  }
}

export interface GeminiConfig {
  key: string;
  model: string;
  base: string;
}

export function geminiConfig(env: Record<string, string | undefined> = process.env): GeminiConfig | null {
  const key = env.GEMINI_API_KEY?.trim();
  if (!key || env.AI_PROVIDER === 'local') return null;
  return {
    key,
    model: env.GEMINI_MODEL?.trim() || 'gemini-3.5-flash-lite',
    base: (env.GEMINI_BASE_URL?.trim() || 'https://generativelanguage.googleapis.com').replace(/\/+$/, ''),
  };
}

/** Always points at the current Flash-Lite, so the app keeps working after the pinned model is retired. */
const SPARE = { version: 'v1beta', model: 'gemini-flash-lite-latest' };

type Input = string | ({ type: 'text'; text: string } | { type: 'audio'; data: string; mime_type: string })[];

export interface Question {
  system: string;
  input: Input;
  schema: object;
  /** Everything, including a second attempt, has to fit in this. */
  budgetMs: number;
}

interface ErrorBody {
  code?: number | string;
  status?: string;
  message?: string;
  details?: { reason?: string; retryDelay?: string }[];
}

/** Errors come as an object or wrapped in an array, with numeric or string codes, depending on who produced them. */
export function readFailure(status: number, body: unknown, retryAfterHeader: string | null = null): GeminiError {
  const envelope = (Array.isArray(body) ? body[0] : body) as { error?: ErrorBody } | null | undefined;
  const { code = '', status: name = '', message = '', details = [] } = envelope?.error ?? {};
  const list = Array.isArray(details) ? details : [];
  const text = [code, name, message, ...list.map((d) => d.reason ?? '')].join(' ').toLowerCase();
  const delay = list.map((d) => Number.parseFloat(d.retryDelay ?? '')).find((n) => n > 0);
  const retryAfter = Math.ceil(Number(retryAfterHeader) || delay || 0);
  const kind: Failure =
    status === 429 || /quota|rate_limit|resource_exhausted/.test(text) ? 'quota'
    : /location|region|country/.test(text) ? 'region'
    : status === 401 || status === 403 || /api[_ ]key|unauthenticated/.test(text) ? 'key'
    : status === 404 || /model.*(?:not found|not supported|deprecated|retired)/.test(text) ? 'model'
    : status >= 500 ? 'busy'
    : 'request';
  return new GeminiError(kind, `${status} ${message || name || code || 'no details'}`.slice(0, 300), retryAfter);
}

interface Interaction {
  status?: string;
  steps?: { type?: string; content?: { type?: string; text?: string }[] }[];
}

function readAnswer(body: Interaction): unknown {
  const text = (body.steps ?? [])
    .filter((s) => s.type === 'model_output')
    .flatMap((s) => s.content ?? [])
    .map((c) => (c.type === 'text' ? (c.text ?? '') : ''))
    .join('');
  if (body.status !== 'completed' || !text) throw new GeminiError('refused', `status ${body.status ?? 'missing'}, ${text.length} characters`);
  try {
    return JSON.parse(text);
  } catch {
    throw new GeminiError('refused', 'the answer is not JSON');
  }
}

const MINUTE = 60_000;
/** How long to leave the API alone after a failure that will not go away by itself. */
const PAUSE: Partial<Record<Failure, number>> = { key: 10 * MINUTE, region: 10 * MINUTE, model: 10 * MINUTE, quota: MINUTE };
const PATIENCE = 2; // slow or broken answers in a row before taking a break

export type Gemini = ReturnType<typeof createGemini>;

export function createGemini({ key, model, base }: GeminiConfig, { now = Date.now }: { now?: () => number } = {}) {
  let route = { version: 'v1', model };
  let paused: { until: number; kind: Failure } | null = null;
  let troubles = 0;

  async function post<T>(path: string, body: object, timeoutMs: number): Promise<T> {
    const signal = AbortSignal.timeout(Math.max(1, Math.round(timeoutMs)));
    let response: Response;
    let data: unknown;
    try {
      response = await fetch(`${base}/${path}`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-goog-api-key': key },
        body: JSON.stringify(body),
        signal,
      });
      const text = await response.text();
      try {
        data = JSON.parse(text);
      } catch {
        data = null; // a proxy's HTML page, for example
      }
    } catch (err) {
      if (signal.aborted) throw new GeminiError('timeout', `no answer within ${Math.round(timeoutMs)} ms`);
      throw new GeminiError('busy', `no connection (${err instanceof Error ? err.message : 'unknown'})`);
    }
    if (!response.ok) throw readFailure(response.status, data, response.headers.get('retry-after'));
    if (!data) throw new GeminiError('busy', 'empty answer');
    return data as T;
  }

  /** Remembers failures and refuses early while a pause lasts. */
  async function guarded<T>(work: () => Promise<T>): Promise<T> {
    if (paused && now() < paused.until) throw new GeminiError(paused.kind, 'paused after an earlier failure', Math.ceil((paused.until - now()) / 1000));
    try {
      const result = await work();
      troubles = 0;
      paused = null;
      return result;
    } catch (err) {
      if (!(err instanceof GeminiError)) throw err;
      troubles = err.kind === 'busy' || err.kind === 'timeout' ? troubles + 1 : 0;
      const pause = troubles >= PATIENCE ? MINUTE / 2 : PAUSE[err.kind];
      if (pause) paused = { kind: err.kind, until: now() + Math.min(Math.max(pause, err.retryAfter * 1000), 60 * MINUTE) };
      throw err;
    }
  }

  return {
    get model() {
      return route.model;
    },

    /** Why the next call would be refused, or null when the API can be used. */
    get trouble(): Failure | null {
      return paused && now() < paused.until ? paused.kind : null;
    },

    /** Asks for JSON that follows `schema`. The shape is still the caller's to verify. */
    ask({ system, input, schema, budgetMs }: Question): Promise<{ answer: unknown; model: string }> {
      const deadline = performance.now() + budgetMs;
      const attempt = async () => {
        const body = {
          model: route.model,
          system_instruction: system,
          input,
          generation_config: { thinking_level: 'minimal', max_output_tokens: 4096 },
          response_format: { type: 'text', mime_type: 'application/json', schema },
          store: false, // the default would keep every phrase on Google's side
        };
        const answer = readAnswer(await post<Interaction>(`${route.version}/interactions`, body, deadline - performance.now()));
        return { answer, model: route.model };
      };
      return guarded(async () => {
        try {
          return await attempt();
        } catch (err) {
          if (!(err instanceof GeminiError)) throw err;
          const enoughTime = deadline - performance.now() > budgetMs / 3;
          if (err.kind === 'model' && route.model !== SPARE.model) route = SPARE;
          else if (err.kind !== 'busy' || !enoughTime) throw err;
          return attempt();
        }
      });
    },

    post: <T>(path: string, body: object, timeoutMs: number): Promise<T> => guarded(() => post<T>(path, body, timeoutMs)),
  };
}

const clients = new Map<string, Gemini | null>();

/**
 * The client for this process, or null when no key is configured. Phrases and live conversations have separate quotas,
 * so one running out must not pause the other.
 */
export function getGemini(purpose: 'phrases' | 'live' = 'phrases'): Gemini | null {
  let client = clients.get(purpose);
  if (client === undefined) {
    const config = geminiConfig();
    client = config && createGemini(config);
    clients.set(purpose, client);
  }
  return client;
}
