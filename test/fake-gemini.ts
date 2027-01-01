// A stand-in for the Gemini API that speaks the same HTTP: used by the unit tests, the end-to-end tests and for trying
// the AI paths without a key.
import { createServer, type IncomingHttpHeaders } from 'node:http';
import type { AddressInfo } from 'node:net';

export interface Call {
  path: string;
  headers: IncomingHttpHeaders;
  body: Record<string, unknown>;
}

export interface Reply {
  status?: number;
  headers?: Record<string, string>;
  body?: unknown;
  delayMs?: number;
}

/** A finished interaction whose text is `answer` as JSON, with a thought step in front like the real thing. */
export const answered = (answer: unknown, status = 'completed'): Reply => ({
  body: { id: 'int_1', status, steps: [{ type: 'thought' }, { type: 'model_output', content: [{ type: 'text', text: typeof answer === 'string' ? answer : JSON.stringify(answer) }] }] },
});

export const action = (type: string, extra: object = {}) => ({
  type, ids: [], query: '', title: '', notes: '', date: '', time: '', priority: '', repeat: '', tags: [], scope: '', ...extra,
});

export async function fakeGemini(handler: (call: Call, n: number) => Reply, port = 0) {
  const calls: Call[] = [];
  const server = createServer((req, res) => {
    const chunks: Buffer[] = [];
    req.on('data', (c: Buffer) => chunks.push(c));
    req.on('end', () => {
      const text = Buffer.concat(chunks).toString();
      const call = { path: req.url ?? '', headers: req.headers, body: (text ? JSON.parse(text) : {}) as Call['body'] };
      calls.push(call);
      const { status = 200, headers = {}, body = {}, delayMs = 0 } = handler(call, calls.length);
      setTimeout(() => {
        res.writeHead(status, { 'content-type': 'application/json', ...headers });
        res.end(typeof body === 'string' ? body : JSON.stringify(body));
      }, delayMs);
    });
  });
  await new Promise<void>((done) => server.listen(port, '127.0.0.1', done));
  return {
    base: `http://127.0.0.1:${(server.address() as AddressInfo).port}`,
    calls,
    close: () => new Promise<void>((done) => {
      server.closeAllConnections();
      server.close(() => done());
    }),
  };
}
