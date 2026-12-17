import { describe, expect, it } from "vitest";
import { compareCompanies, nameSimilarity, type ExistingCompany, type IncomingCompany } from "@/domain/companies/dedupe";
import { domainMatches, normaliseEmail, normaliseName, normalisePhone, normaliseUrl } from "@/domain/companies/normalise";

describe("normaliseUrl", () => {
  it.each([
    ["example.ae", "example.ae"],
    ["https://www.example.ae/about?utm_source=x#team", "example.ae"],
    ["http://shop.example.co.ae:8080/", "example.co.ae"],
    ["example.com:443/path", "example.com"],
    ["studio.wixsite.com/home", "studio.wixsite.com"],
    ["EXAMPLE.AE.", "example.ae"],
  ])("reads the company domain from %s", (input, domain) => expect(normaliseUrl(input)?.domain).toBe(domain));

  it.each(["", "not a url", "javascript:alert(1)", "data:text/html,x", "ftp://example.com", "http://127.0.0.1/", "http://169.254.169.254/latest", "localhost", "http://[::1]/", "https://user:pass@example.com", "intranet", "server.internal"])(
    "refuses %s", (input) => expect(normaliseUrl(input)).toBeNull());

  it("strips tracking but keeps meaningful parameters", () => expect(normaliseUrl("https://a.ae/p?id=3&utm_medium=x&gclid=1")?.url).toBe("https://a.ae/p?id=3"));
  it("never identifies a company by a social profile", () => {
    expect(normaliseUrl("https://www.linkedin.com/company/example")).toMatchObject({ domain: null, isSharedPlatform: true });
    expect(normaliseUrl("instagram.com/example")?.domain).toBeNull();
  });
  it("matches subdomains but not lookalikes", () => {
    expect(domainMatches("ae.yelp.com", ["yelp.com"])).toBe(true);
    expect(domainMatches("notyelp.com", ["yelp.com"])).toBe(false);
  });
});

describe("normaliseName", () => {
  it.each([
    ["Example Interiors L.L.C", "example interiors"],
    ["The Example Interiors Co.", "example interiors"],
    ["Example & Partners FZ-LLC", "example and partners"],
    ["شركة المثال للتصميم ذ.م.م", "المثال للتصميم"],
    ["أَمثال", "امثال"],
  ])("%s", (input, key) => expect(normaliseName(input)).toBe(key));
  it("never returns an empty key", () => expect(normaliseName("The Company LLC")).not.toBe(""));
});

describe("normalisePhone and normaliseEmail", () => {
  it.each([["04 321 0000", "+97143210000"], ["+971 4 321 0000", "+97143210000"], ["00971 4 321 0000", "+97143210000"]])("%s", (a, b) => expect(normalisePhone(a)).toBe(b));
  it.each(["", "12", "call us"])("refuses %s", (a) => expect(normalisePhone(a)).toBeNull());
  it("checks email shape", () => {
    expect(normaliseEmail(" Info@Example.AE ")).toBe("info@example.ae");
    expect(normaliseEmail("a@b")).toBeNull();
    expect(normaliseEmail("a@b.ae, c@d.ae")).toBeNull();
  });
});

describe("compareCompanies", () => {
  const existing: ExistingCompany = { id: "1", name: "Example Interiors LLC", nameEstablished: true, domain: "example.ae", domains: ["example.ae"], phones: ["+97143210000"], licensedIds: [{ issuer: "acme", value: "42" }] };
  const incoming = (over: Partial<IncomingCompany>): IncomingCompany => ({ name: null, domain: null, phone: null, licensedId: null, ...over });

  it("treats the same domain as the same company", () => expect(compareCompanies(incoming({ domain: "example.ae", name: "Other" }), existing)).toMatchObject({ kind: "same", reason: "domain" }));
  it("needs the issuer as well as the licensed id", () => {
    expect(compareCompanies(incoming({ licensedId: { issuer: "acme", value: "42" } }), existing).kind).toBe("same");
    expect(compareCompanies(incoming({ licensedId: { issuer: "other", value: "42" } }), existing).kind).toBe("none");
  });
  it("only suggests a match for the same name with another website", () => {
    expect(compareCompanies(incoming({ name: "Example Interiors", domain: "example-interiors.com" }), existing)).toMatchObject({ kind: "possible", reasons: ["Same name", "Different websites"] });
  });
  it("only suggests a match for a shared phone", () => expect(compareCompanies(incoming({ name: "Unrelated Trading", phone: "+97143210000" }), existing)).toMatchObject({ kind: "possible", reasons: ["Same phone number"] }));
  it("joins the same name and phone only when there is no website to disagree", () => {
    expect(compareCompanies(incoming({ name: "Example Interiors", phone: "+97143210000" }), existing).kind).toBe("same");
    expect(compareCompanies(incoming({ name: "Example Interiors", phone: "+97143210000", domain: "other.ae" }), existing).kind).toBe("possible");
  });
  it("ignores a name that is only a domain placeholder", () => expect(compareCompanies(incoming({ name: "Example Interiors" }), { ...existing, nameEstablished: false }).kind).toBe("none"));
  it("finds no match between different companies", () => expect(compareCompanies(incoming({ name: "Gulf Steel Works", domain: "gulfsteel.ae" }), existing).kind).toBe("none"));
  it("scores similarity between 0 and 1", () => {
    expect(nameSimilarity("example", "example")).toBe(1);
    expect(nameSimilarity("", "example")).toBe(0);
  });
});
