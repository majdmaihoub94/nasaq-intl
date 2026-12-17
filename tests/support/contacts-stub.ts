/** Local stand-ins for Apollo, Hunter and Claude's drafting. Tests only. */
import type { StubReply, StubRequest } from "./tavily-stub";

export interface HunterEmail { value: string; type?: "personal" | "generic"; provenance?: "found" | "inferred"; first_name?: string; last_name?: string; position?: string; verification?: { date: string | null; status: string | null } }
export interface ApolloPerson { id: string; first_name: string; last_name: string; title: string; email: string | null; email_status: string | null; linkedin_url?: string | null }

export interface ContactWorld {
  hunter?: Record<string, HunterEmail[]>;
  /** Hunter's verdict for each address. */
  verdicts?: Record<string, string>;
  apollo?: Record<string, ApolloPerson[]>;
  /** Replies to Claude draft requests. */
  draft?: (data: { evidence: { number: number; value: string; quote: string | null }[] }, task: string) => StubReply;
  /** Overrides any reply. */
  fail?: (request: StubRequest) => StubReply | undefined;
}

export const draftReply = (output: { subject: string; body: string; evidence: number[] }): StubReply => ({
  headers: { "request-id": "req_stub" },
  body: {
    id: "msg_stub", type: "message", role: "assistant", model: "claude-opus-5-5", stop_reason: "end_turn", stop_sequence: null,
    content: [{ type: "text", text: JSON.stringify(output) }], usage: { input_tokens: 3_000, output_tokens: 300 },
  },
});

export function contactStub(world: ContactWorld) {
  return (request: StubRequest): StubReply => {
    const failed = world.fail?.(request);
    if (failed) return failed;
    const url = new URL(request.path, "http://stub");
    if (url.pathname === "/v2/domain-search") {
      return { headers: { "X-Credits-Used": "1" }, body: { data: { emails: world.hunter?.[url.searchParams.get("domain") ?? ""] ?? [], pattern: "{first}" } } };
    }
    if (url.pathname === "/v2/email-verifier") {
      const status = world.verdicts?.[url.searchParams.get("email") ?? ""] ?? "unknown";
      return { headers: { "X-Credits-Used": "1" }, body: { data: { status, score: status === "valid" ? 95 : 40 } } };
    }
    if (url.pathname === "/api/v1/mixed_people/api_search") {
      const people = world.apollo?.[url.searchParams.get("q_organization_domains_list[]") ?? ""] ?? [];
      return { body: { people: people.map((p) => ({ id: p.id, first_name: p.first_name, last_name_obfuscated: `${p.last_name[0]}***`, title: p.title, has_email: Boolean(p.email) })), total_entries: people.length } };
    }
    if (url.pathname === "/api/v1/people/match") {
      const person = Object.values(world.apollo ?? {}).flat().find((p) => p.id === url.searchParams.get("id"));
      return { body: { person: person ? { ...person, name: `${person.first_name} ${person.last_name}` } : null } };
    }
    if (url.pathname === "/v1/messages") {
      const messages = request.body.messages as { content: string | { type: string; content?: string }[] }[];
      const data = JSON.parse((messages[2]!.content as { content: string }[])[0]!.content) as Parameters<NonNullable<ContactWorld["draft"]>>[0];
      return world.draft?.(data, String(messages[0]!.content)) ?? { status: 500, body: {} };
    }
    return { status: 404, body: {} };
  };
}
