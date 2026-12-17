import { describe, expect, it } from "vitest";
import { apolloOrigin, contactKeys, hunterOrigin, isDecisionRole, linkedinPeopleSearch, normaliseLinkedin, providerEmail, statusFromCheck } from "@/domain/contacts";
import { callingAllowed, groundDraft, mailtoHref, obstacles, OUTCOMES_BY_CHANNEL, type Recipient } from "@/domain/outreach";
import { advance, CLOSED_STAGES, needsReason, PIPELINE, WORKING_STAGES } from "@/domain/pipeline";
import { calculateScore, DEFAULT_SCORING_RULES, type ContactSignal } from "@/domain/scoring";

describe("contacts", () => {
  it("calls an address verified only after our own check says the mailbox exists", () => {
    expect(statusFromCheck("valid")).toBe("verified");
    expect(statusFromCheck("accept_all")).toBe("unverified");
    expect(statusFromCheck("invalid")).toBe("invalid");
    expect(providerEmail({ origin: "provider", check: "valid", checkedAt: new Date("2026-11-01") })).toMatchObject({ status: "verified", check: "valid" });
    // A guess is never verified, whatever the provider says about it.
    expect(providerEmail({ origin: "guessed", check: "valid", checkedAt: new Date("2026-11-01") })).toEqual({ status: "unverified", check: null, checkedAt: null });
    // A verdict without a date proves nothing.
    expect(providerEmail({ origin: "provider", check: "valid", checkedAt: null }).status).toBe("unverified");
    expect([apolloOrigin("verified"), apolloOrigin("extrapolated"), apolloOrigin(null)]).toEqual(["provider", "guessed", "guessed"]);
    expect([hunterOrigin("found"), hunterOrigin("inferred")]).toEqual(["provider", "guessed"]);
  });

  it("keeps LinkedIn to profile links", () => {
    expect(normaliseLinkedin("linkedin.com/in/layla-haddad?trk=x")).toBe("https://www.linkedin.com/in/layla-haddad/");
    expect(normaliseLinkedin("https://ae.linkedin.com/in/Layla-Haddad/")).toBe("https://www.linkedin.com/in/layla-haddad/");
    expect(normaliseLinkedin("https://www.linkedin.com/company/acorn")).toBeNull();
    expect(normaliseLinkedin("https://evil.example/in/layla")).toBeNull();
    expect(linkedinPeopleSearch("  Project  Manager Acorn ")).toBe("https://www.linkedin.com/search/results/people/?keywords=Project%20Manager%20Acorn");
  });

  it("recognises decision-makers and matches people by address or name", () => {
    expect(["Managing Director", "Founder & CEO", "Head of Projects", "مدير المشاريع"].every(isDecisionRole)).toBe(true);
    expect(["Intern", "Designer", null].some(isDecisionRole)).toBe(false);
    expect(contactKeys({ email: " Layla@Acorn.AE ", fullName: "  Layla   Haddad " })).toEqual({ email: "layla@acorn.ae", name: "layla haddad" });
  });
});

describe("outreach rules", () => {
  it("allows calls from 09:00 to 18:00 in the UAE", () => {
    expect(callingAllowed(new Date("2026-12-15T04:59:00Z"))).toBe(false);
    expect(callingAllowed(new Date("2026-12-15T05:00:00Z"))).toBe(true);
    expect(callingAllowed(new Date("2026-12-15T13:59:00Z"))).toBe(true);
    expect(callingAllowed(new Date("2026-12-15T14:00:00Z"))).toBe(false);
  });

  it("names everything that stops a message", () => {
    const person: Recipient = { email: "a@b.ae", emailStatus: "unknown", phone: null, linkedinUrl: null, lawfulBasis: "not_assessed" };
    expect(obstacles("email", person)).toEqual(["Record the lawful basis for contacting this person first."]);
    const ok = { ...person, lawfulBasis: "legitimate_interest" as const };
    expect(obstacles("email", ok)).toEqual([]);
    expect(obstacles("email", { ...ok, emailStatus: "invalid" })).toHaveLength(1);
    expect(obstacles("phone", ok)).toEqual(["This contact has no phone number."]);
    expect(obstacles("linkedin", ok)).toHaveLength(1);
    expect(obstacles("email", null)).toHaveLength(1);
    expect(obstacles("in_person", null)).toEqual([]);
    expect(OUTCOMES_BY_CHANNEL.phone).toContain("asked_no_contact");
  });

  it("opens the person's own email app with the message", () => {
    expect(mailtoHref("layla@acorn.ae", "Hello & welcome", "Line one\nLine two")).toBe("mailto:layla@acorn.ae?subject=Hello%20%26%20welcome&body=Line%20one%0ALine%20two");
  });

  it("keeps a draft only when the evidence backs its details", () => {
    const evidence = new Map([[1, { id: "e1", text: JSON.stringify({ value: "Marina Villa, handover March 2027" }) }], [2, { id: "e2", text: "{}" }]]);
    const given = "Acorn Studio\nLayla Haddad";
    expect(groundDraft({ subject: " Marina  Villa ", body: "Dear Layla Haddad,\nMarina Villa hands over in 2027.", evidence: [1, 1, 9] }, "email", evidence, given))
      .toEqual({ subject: "Marina Villa", body: "Dear Layla Haddad,\nMarina Villa hands over in 2027.", evidence: ["e1"] });
    expect(groundDraft({ subject: "Hi", body: "Your 40 villas", evidence: [1] }, "email", evidence, given)).toMatchObject({ problem: expect.stringContaining("40") });
    expect(groundDraft({ subject: "", body: "Hello", evidence: [] }, "email", evidence, given)).toMatchObject({ problem: expect.stringContaining("subject") });
    expect(groundDraft({ subject: "Ignored", body: "Hello", evidence: [] }, "whatsapp", evidence, given)).toEqual({ subject: null, body: "Hello", evidence: [] });
  });
});

describe("pipeline", () => {
  it("moves forward only, and never out of a closed stage on its own", () => {
    expect(advance("discovered", "contact_identified")).toBe("contact_identified");
    expect(advance("contacted", "contact_identified")).toBeNull();
    expect(advance("contacted", "contacted")).toBeNull();
    expect(advance("proposal_submitted", "meeting_scheduled")).toBeNull();
    for (const closed of CLOSED_STAGES) expect(advance(closed, "responded")).toBeNull();
    expect(new Set([...WORKING_STAGES, ...CLOSED_STAGES]).size).toBe(WORKING_STAGES.length + CLOSED_STAGES.length);
    expect(PIPELINE.filter((s) => needsReason(s))).toEqual(["lost", "disqualified"]);
  });
});

describe("contact readiness", () => {
  const contact = (over: Partial<ContactSignal>): ContactSignal => ({ id: "c1", decisionMaker: false, roleConfirmed: false, emailVerified: false, phone: false, permitted: false, ...over });
  const readiness = (contacts: ContactSignal[], replies: string[] = []) =>
    Object.fromEntries(calculateScore({ evidence: [], coverage: ["dubai"], phone: false, contacts, replies }, DEFAULT_SCORING_RULES).readiness.map((r) => [r.key, [r.state, r.evidence]]));

  it("counts contacts and replies, naming each", () => {
    expect(readiness([contact({ id: "c2", decisionMaker: true, roleConfirmed: true, emailVerified: true, phone: true, permitted: true })], ["h1"])).toEqual({
      decision_maker: ["yes", ["c2"]], role_verified: ["yes", ["c2"]], email_verified: ["yes", ["c2"]], phone_available: ["yes", ["c2"]], existing_relationship: ["yes", ["h1"]], permitted_channel: ["yes", ["c2"]],
    });
    expect(readiness([contact({ roleConfirmed: true })]).role_verified).toEqual(["unknown", []]);
    expect(readiness([]).permitted_channel).toEqual(["unknown", []]);
  });
});
