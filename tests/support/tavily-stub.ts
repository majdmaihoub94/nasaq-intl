/** A local stand-in for Tavily's search endpoint. Tests only: the adapter accepts localhost but the app has no switch to use this. */
import { createServer, type IncomingHttpHeaders, type ServerResponse } from "node:http";

export interface StubRequest { path: string; body: Record<string, unknown>; headers: IncomingHttpHeaders }
export type StubReply = { status?: number; headers?: Record<string, string>; body?: unknown; raw?: string } | "hang";

export async function startTavilyStub(respond: (request: StubRequest, index: number) => StubReply, port = 0) {
  const requests: StubRequest[] = [];
  let handler = respond;
  const open = new Set<ServerResponse>();
  const server = createServer((req, res) => {
    let text = "";
    req.on("data", (chunk: Buffer) => (text += chunk.toString()));
    req.on("end", () => {
      const request = { path: req.url ?? "/", body: JSON.parse(text || "{}") as Record<string, unknown>, headers: req.headers };
      requests.push(request);
      const reply = handler(request, requests.length - 1);
      if (reply === "hang") return void open.add(res);
      res.writeHead(reply.status ?? 200, { "Content-Type": "application/json", ...reply.headers });
      res.end(reply.raw ?? JSON.stringify(reply.body ?? {}));
    });
  });
  await new Promise<void>((resolve) => server.listen(port, "127.0.0.1", resolve));
  const address = server.address() as { port: number };
  return {
    url: `http://127.0.0.1:${address.port}`, requests,
    respondWith(next: typeof respond) {
      handler = next;
      requests.length = 0;
    },
    stop: () => new Promise<void>((resolve) => {
      open.forEach((r) => r.destroy());
      server.closeAllConnections();
      server.close(() => resolve());
    }),
  };
}

export const page = (results: { title: string; url: string; content?: string; score?: number }[], credits: number | null = 1): StubReply => ({
  body: { results, request_id: "stub-request", ...(credits === null ? {} : { usage: { credits } }) },
});
