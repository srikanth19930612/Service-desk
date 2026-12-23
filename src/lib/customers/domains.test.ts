// Phase 421: reading and checking a customer's mail domains.
import { describe, expect, it } from "vitest";
import { cleanDomain, domainOf, domainRefusal, lookupDomains, parseDomains } from "./domains";

describe("a mail address's domain", () => {
  it("is what follows the last @, lower case", () => {
    expect(domainOf("Asha.Rao@Acme.Example")).toBe("acme.example");
    expect(domainOf('"odd@name"@mail.acme.example')).toBe("mail.acme.example");
  });
  it("is nothing for what is not an address", () => {
    expect(domainOf("")).toBeNull();
    expect(domainOf(null)).toBeNull();
    expect(domainOf("no-at-sign")).toBeNull();
    expect(domainOf("@acme.example")).toBeNull();
    expect(domainOf("a@localhost")).toBeNull();
    expect(domainOf("a@bad_domain.example")).toBeNull();
  });
});

describe("a domain as typed", () => {
  it("is tidied", () => {
    expect(cleanDomain("  @Acme.Example ")).toBe("acme.example");
    expect(cleanDomain("https://www.acme.example/contact?x=1")).toBe("acme.example");
    expect(cleanDomain("someone@acme.example")).toBe("acme.example");
    expect(cleanDomain("acme.example.")).toBe("acme.example");
  });
  it("is refused when it is not one", () => {
    expect(cleanDomain("acme")).toBeNull();
    expect(cleanDomain("acme..example")).toBeNull();
    expect(cleanDomain("-acme.example")).toBeNull();
    expect(cleanDomain("ac me.example")).toBeNull();
    expect(cleanDomain("")).toBeNull();
  });
  it("is read from a box of text, once each", () => {
    expect(parseDomains("acme.example, ACME.example\n@beta.example; nonsense")).toEqual({ domains: ["acme.example", "beta.example"], bad: ["nonsense"] });
    expect(parseDomains(null)).toEqual({ domains: [], bad: [] });
  });
});

describe("whose domain it can be", () => {
  it("never a public mail service's", () => {
    expect(domainRefusal("gmail.com")).toMatch(/public mail service/);
    expect(domainRefusal("rediffmail.com")).toMatch(/public mail service/);
    expect(domainRefusal("acme.example")).toBeNull();
    // Nor a name every company of a country registers under.
    expect(domainRefusal("co.in")).toMatch(/shared by every company/);
    expect(domainRefusal("acme.co.in")).toBeNull();
    expect(domainRefusal("co.example")).toBeNull();
  });
  it("covers its subdomains: the nearest name is looked up first", () => {
    expect(lookupDomains("mail.acme.co.in")).toEqual(["mail.acme.co.in", "acme.co.in", "co.in"]);
    expect(lookupDomains("acme.example")).toEqual(["acme.example"]);
  });
});