import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";

export interface Request { method: string; path: string; query: URLSearchParams; headers: IncomingMessage["headers"]; raw: Buffer; json: any }
export type Answer = (code: number, body: unknown, headers?: Record<string, string>) => void;

/** A small server on this computer that stands in for an online service. */
export async function listen(handle: (req: Request, answer: Answer, res: ServerResponse, base: string) => unknown) {
  const server = createServer(async (req, res) => {
    const chunks: Buffer[] = [];
    for await (const c of req) chunks.push(c as Buffer);
    const raw = Buffer.concat(chunks), url = new URL(req.url!, base), type = req.headers["content-type"] ?? "";
    const answer: Answer = (code, body, headers = {}) => {
      const binary = Buffer.isBuffer(body);
      res.writeHead(code, { ...(binary ? {} : { "content-type": "application/json" }), ...headers });
      res.end(binary ? body : JSON.stringify(body));
    };
    try {
      await handle({ method: req.method!, path: url.pathname, query: url.searchParams, headers: req.headers, raw, json: type.includes("json") && raw.length ? JSON.parse(raw.toString()) : null }, answer, res, base);
    } catch (e) {
      console.error("[stand-in]", e);
      if (!res.headersSent) answer(500, { error: String(e) });
    }
  });
  await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  return { base, close: () => { server.closeAllConnections(); server.close(); } };
}
