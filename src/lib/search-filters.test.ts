import { describe, expect, it } from "vitest";
import { hasFilters, parseSearchFilters } from "./search-filters";
import { filterStart, SEARCH_FILTERS } from "./search-hints";

const TODAY = "2026-12-23";
const parse = (q: string) => parseSearchFilters(q, TODAY);

describe("parseSearchFilters: plain queries stay as they are (Phase 405)", () => {
  it("leaves words and references alone", () => {
    for (const q of ["printer on floor 3", "INC-42", "#42", "vpn", ""]) {
      const p = parse(q);
      expect(p, q).toEqual({ words: q, cs: {}, created: "", applied: [], errors: [] });
      expect(hasFilters(p), q).toBe(false);
    }
  });

  it("takes only the known names for filters: any other word before a colon is text", () => {
    for (const q of ["error: disk full", "re: your printer", "website: down", "last updated by: lee", "maintenance: weekly", "10:30 meeting", "date: 2026-12-01"]) {
      expect(parse(q).words, q).toBe(q);
      expect(hasFilters(parse(q)), q).toBe(false);
    }
  });

  it("trims the query", () => {
    expect(parse("  printer  ").words).toBe("printer");
  });
});

describe("parseSearchFilters: column filters", () => {
  it("reads a filter with no other words: a search of its own", () => {
    const p = parse("status: open");
    expect(p).toEqual({ words: "", cs: { status: "open" }, created: "", applied: ["Status: open"], errors: [] });
    expect(hasFilters(p)).toBe(true);
  });

  it("runs a value up to the next filter, and keeps the words before the first", () => {
    const p = parse("printer jam status: on hold requester: lee wong");
    expect(p.words).toBe("printer jam");
    expect(p.cs).toEqual({ status: "on hold", requester: "lee wong" });
    expect(p.applied).toEqual(["Status: on hold", "Requester: lee wong"]);
    expect(p.errors).toEqual([]);
  });

  it("ends a quoted value at its closing quote: what follows is text again", () => {
    const p = parse('status: "on hold" printer jam');
    expect(p.cs).toEqual({ status: "on hold" });
    expect(p.words).toBe("printer jam");
    // A quote left open takes the rest.
    expect(parse('status: "on hold').cs).toEqual({ status: "on hold" });
  });

  it("reads every column filter the hints offer", () => {
    const p = parse("technician: sam group: network priority: high category: hardware site: north");
    expect(p.cs).toEqual({ technician: "sam", group: "network", priority: "high", category: "hardware", site: "north" });
    expect(p.words).toBe("");
  });

  it("ignores case and spare spaces in a filter's name", () => {
    expect(parse("STATUS : Open").cs).toEqual({ status: "Open" });
    expect(parse("Request  ID: 42").cs).toEqual({ id: "42" });
    expect(parse("status:open").cs).toEqual({ status: "open" });
  });

  it("needs a filter's name to start a word", () => {
    expect(parse("mystatus: open").cs).toEqual({});
    expect(parse("printer status: open").cs).toEqual({ status: "open" });
  });

  it("takes the request number with or without its prefix, and leaves later words as text", () => {
    expect(parse("request id: 42").cs).toEqual({ id: "42" });
    expect(parse("request id: INC-42").cs).toEqual({ id: "INC-42" });
    expect(parse("request id: #42").cs).toEqual({ id: "#42" });
    const p = parse("request id: inc 42 printer");
    expect(p.cs).toEqual({ id: "inc 42" });
    expect(p.words).toBe("printer");
    expect(p.applied).toEqual(["Request id: inc 42"]);
  });

  it("cuts a value at the length the request list keeps", () => {
    expect(parse(`requester: ${"a".repeat(150)}`).cs.requester).toHaveLength(100);
  });

  it("lets a later filter of the same name win", () => {
    expect(parse("status: open status: closed").cs).toEqual({ status: "closed" });
  });
});

describe("parseSearchFilters: created dates are closed spans", () => {
  it("reads a day", () => {
    const p = parse("created date: 2026-12-05");
    expect(p.created).toBe("2026-12-05");
    expect(p.applied).toEqual(["Created on 5 Dec 2026"]);
    expect(hasFilters(p)).toBe(true);
  });

  it("reads today and yesterday", () => {
    expect(parse("created date: today").created).toBe(TODAY);
    expect(parse("created date: Yesterday").created).toBe("2026-12-22");
  });

  it("writes 'after' as the next day up to today", () => {
    const p = parse("created date after: 2026-12-01");
    expect(p.created).toBe(`2026-12-02..${TODAY}`);
    expect(p.applied).toEqual(["Created from 2 Dec 2026 to 23 Dec 2026"]);
    // After yesterday is today alone.
    expect(parse("created date after: yesterday").created).toBe(TODAY);
  });

  it("writes 'before' from the first day counted up to the day before", () => {
    const p = parse("created date before: 2026-12-10");
    expect(p.created).toBe("2000-01-01..2026-12-09");
    expect(p.applied).toEqual(["Created up to 9 Dec 2026"]);
  });

  it("reads 'between' with either separator, both days included, in either order", () => {
    expect(parse("created date between: 2026-12-01..2026-12-05").created).toBe("2026-12-01..2026-12-05");
    expect(parse("created date between: 2026-12-01-2026-12-05").created).toBe("2026-12-01..2026-12-05");
    expect(parse("created date between: 2026-12-01 to 2026-12-05").created).toBe("2026-12-01..2026-12-05");
    expect(parse("created date between: 2026-12-05..2026-12-01").created).toBe("2026-12-01..2026-12-05");
    expect(parse("created date between: 2026-12-05..2026-12-05").created).toBe("2026-12-05");
  });

  it("narrows one span with several date filters", () => {
    expect(parse("created date after: 2026-12-01 created date before: 2026-12-10").created).toBe("2026-12-02..2026-12-09");
  });

  it("keeps the words after a date as text, and mixes with column filters", () => {
    const p = parse("vpn created date: 2026-12-05 keeps dropping status: open");
    expect(p.words).toBe("vpn keeps dropping");
    expect(p.created).toBe("2026-12-05");
    expect(p.cs).toEqual({ status: "open" });
    expect(p.applied).toEqual(["Status: open", "Created on 5 Dec 2026"]);
  });

  it("only ever writes a day or a span with both ends", () => {
    for (const q of ["created date: 2026-12-05", "created date after: 2026-12-01", "created date before: 2026-12-10", "created date between: 2026-12-01..2026-12-05", "created date after: 2020-01-01 created date before: today"]) {
      expect(parse(q).created, q).toMatch(/^\d{4}-\d{2}-\d{2}(\.\.\d{4}-\d{2}-\d{2})?$/);
    }
  });
});

describe("parseSearchFilters: what cannot be read is said, not guessed", () => {
  it("reports a filter without a value", () => {
    expect(parse("status:").errors).toEqual(['"status:" needs a value after it.']);
    expect(parse("status: requester: lee").errors).toHaveLength(1);
  });

  it("reports a day that is not one", () => {
    for (const q of ["created date: tomorrow", "created date: 2026-02-30", "created date after: 5 Dec", "created date before: 12/05/2026"]) {
      const p = parse(q);
      expect(p.errors, q).toHaveLength(1);
      expect(p.created, q).toBe("");
    }
  });

  it("reports 'between' without two days", () => {
    expect(parse("created date between: 2026-12-01").errors).toHaveLength(1);
    expect(parse("created date between: 2026-12-01..soon").errors).toHaveLength(1);
  });

  it("reports a request id that is not a number", () => {
    expect(parse("request id: printer").errors).toEqual(['"request id: printer" is not a request number.']);
    expect(parse("request id: printer").cs).toEqual({});
  });

  it("reports date filters no day can meet", () => {
    expect(parse("created date after: today").errors).toEqual(["No day fits the created date filters."]);
    expect(parse("created date after: 9999-12-31").errors).toEqual(["No day fits the created date filters."]);
    expect(parse("created date: 2026-12-01 created date: 2026-12-02").errors).toEqual(["No day fits the created date filters."]);
    expect(parse("created date after: 2026-12-10 created date before: 2026-12-05").created).toBe("");
  });

  it("writes no created span while another filter is in error", () => {
    const p = parse("created date: 2026-12-05 created date after: nonsense");
    expect(p.errors).toHaveLength(1);
    expect(p.created).toBe("");
  });
});

describe("the hints and the parser agree", () => {
  it("reads every hint the box offers as a filter", () => {
    const sample: Record<string, string> = {
      id: "42",
      status: "open",
      requester: "lee",
      createdAfter: "2026-12-01",
      createdOn: "2026-12-05",
      createdBetween: "2026-12-01..2026-12-05",
      createdBefore: "2026-12-10",
      technician: "sam",
      group: "network",
      priority: "high",
      category: "hardware",
      site: "north",
    };
    for (const f of SEARCH_FILTERS) {
      const p = parse(`${filterStart(f)}${sample[f.key]}`);
      expect(p.errors, f.prefix).toEqual([]);
      expect(hasFilters(p), f.prefix).toBe(true);
      expect(p.words, f.prefix).toBe("");
    }
  });

  it("offers the reference's six first, the rest under More", () => {
    expect(SEARCH_FILTERS.filter((f) => !f.more).map((f) => `${f.prefix} ${f.value}`)).toEqual([
      "request id request id",
      "status status name",
      "requester requester name",
      "created date after date",
      "created date date",
      "created date between date-date",
    ]);
    expect(SEARCH_FILTERS.filter((f) => f.more).length).toBeGreaterThan(0);
  });

  it("leaves out the filters the list answers from other tables", () => {
    const names = SEARCH_FILTERS.map((f) => f.prefix);
    expect(names).not.toContain("last updated by");
    expect(names).not.toContain("maintenance");
  });
});
