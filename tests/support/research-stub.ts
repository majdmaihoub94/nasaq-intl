/** Local stand-ins for Firecrawl, Claude and the websites they read. Tests only. */
import type { Advice } from "../../src/domain/research/advice";
import type { Extraction } from "../../src/domain/research/evidence";
import type { StubReply, StubRequest } from "./tavily-stub";

export interface Site { robots?: string | number; pages: Record<string, { text: string; title?: string; status?: number; redirect?: string }> }
export interface ClaudeCall { kind: "extract" | "advise"; system: string; data: { pages?: { page: number; url: string; text: string }[]; evidence?: { number: number; value: string; quote: string | null }[] }; body: Record<string, unknown> }

export const claim = (over: Partial<Extraction["claims"][number]>): Extraction["claims"][number] => ({
  field: "description", value: "x", quote: "x", page: 1, confidence: "high", factor: "none", strength: "none", projectStage: "unknown", statedDate: "", ...over,
});
export const advice = (over: Partial<Advice> = {}): Advice => ({ angle: [], summary: [], signals: [], relevance: [], services: [], approach: [], offer: [], nextAction: "", objections: [], risks: [], questions: [], ...over });

export const claudeReply = (output: unknown, over: Record<string, unknown> = {}): StubReply => ({
  headers: { "request-id": "req_stub" },
  body: {
    id: "msg_stub", type: "message", role: "assistant", model: "claude-opus-5-5", stop_reason: "end_turn", stop_sequence: null,
    content: [{ type: "text", text: typeof output === "string" ? output : JSON.stringify(output) }], usage: { input_tokens: 10_000, output_tokens: 1_000 }, ...over,
  },
});

/** Tavily's answer when research searches public sources. By default it finds nothing. */
export type SearchReply = (request: StubRequest) => StubReply;
const nothingFound: SearchReply = () => ({ body: { results: [], request_id: "stub-search", usage: { credits: 1 } } });

export function researchStub(sites: Record<string, Site>, claude: (call: ClaudeCall) => StubReply, firecrawl?: (request: StubRequest) => StubReply | undefined, search: SearchReply = nothingFound) {
  return (request: StubRequest): StubReply => {
    if (request.path === "/search") return search(request);
    if (request.path.startsWith("/robots")) {
      const robots = sites[new URL(request.path, "http://stub").searchParams.get("host")!.replace(/^www\./, "")]?.robots ?? 404;
      return typeof robots === "number" ? { status: robots, raw: "" } : { raw: robots };
    }
    if (request.path.startsWith("/v2/")) {
      const special = firecrawl?.(request);
      if (special) return special;
      const url = new URL(String(request.body.url));
      const site = sites[url.hostname.replace(/^www\./, "")];
      if (request.path === "/v2/map") return { body: { success: true, links: Object.keys(site?.pages ?? {}).map((path) => ({ url: new URL(path, url).toString() })) } };
      const found = site?.pages[url.pathname];
      return { body: { success: true, data: { markdown: found?.text ?? "Not found", metadata: { title: found?.title, statusCode: found ? (found.status ?? 200) : 404, sourceURL: url.toString(), url: found?.redirect ?? url.toString() } } } };
    }
    const messages = request.body.messages as { content: { type: string; content?: string }[] }[];
    const data = JSON.parse(messages[2]!.content[0]!.content!) as ClaudeCall["data"];
    return claude({ kind: data.pages ? "extract" : "advise", system: String(request.body.system), data, body: request.body });
  };
}
