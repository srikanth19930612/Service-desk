import { describe, expect, it } from "vitest";
import {
  DEFAULT_TARGETS,
  isTechnician,
  judge,
  loadEnvFile,
  nextPage,
  numberOption,
  pageProblem,
  parseEnvFile,
  parseOptions,
  parseRamp,
  percentile,
  pickWeighted,
  reportMarkdown,
  runSettings,
  SIGNED_IN_MARK,
  stats,
  summariseSteps,
  testMailSource,
  thinkMs,
  writerStats,
  type LoadResult,
  type Sample,
} from "./plan";

const seq = (...values: number[]) => {
  let i = 0;
  return () => values[i++ % values.length];
};

describe("what a simulated person opens", () => {
  it("picks by weight", () => {
    const items = [{ name: "a", weight: 1 }, { name: "b", weight: 3 }];
    expect(pickWeighted(items, () => 0).name).toBe("a");
    expect(pickWeighted(items, () => 0.24).name).toBe("a");
    expect(pickWeighted(items, () => 0.26).name).toBe("b");
    expect(pickWeighted(items, () => 0.999).name).toBe("b");
  });

  it("opens a request the person may see, and skips single requests when there are none", () => {
    const ctx = { requestNumbers: [41, 42], words: ["printer"] };
    // The technician pages in order: Home 15, Request list 30, Request 30 (from 45 to 75 of 100).
    expect(nextPage("technician", ctx, seq(0.5, 0.99))).toEqual({ name: "Request", path: "/requests/42" });
    // The requester pages: Portal home 30, My requests 30, My request 25 (from 60 to 85 of 100).
    expect(nextPage("requester", ctx, seq(0.7, 0)).path).toBe("/portal/requests/41");
    for (let i = 0; i < 50; i++) {
      const p = nextPage("requester", { requestNumbers: [], words: [] }, Math.random);
      expect(p.name).not.toBe("My request");
    }
    // Without the Request page the technician's weights add up to 70; Request search is 45 to 55.
    expect(nextPage("technician", { requestNumbers: [], words: ["Wi-Fi"] }, seq(0.7, 0)).path).toBe("/requests?q=Wi-Fi");
  });

  it("pauses between half and one and a half times the mean", () => {
    expect(thinkMs(10_000, () => 0)).toBe(5000);
    expect(thinkMs(10_000, () => 0.999)).toBe(14_990);
  });

  it("keeps the technicians' share as people are added", () => {
    const techs = (n: number, share: number) => Array.from({ length: n }, (_, i) => isTechnician(i, share)).filter(Boolean).length;
    expect(techs(10, 0.2)).toBe(2);
    expect(techs(100, 0.2)).toBe(20);
    expect(techs(25, 0.2)).toBe(5);
    expect(techs(7, 0)).toBe(0);
    expect(techs(7, 1)).toBe(7);
  });
});

describe("a page counts only when it is a real signed-in page", () => {
  const page = `<html><button ${SIGNED_IN_MARK}></button></html>`;
  it("passes a signed-in page", () => expect(pageProblem(200, null, page)).toBeNull());
  it("fails a redirect to the sign-in page, however fast", () => {
    expect(pageProblem(307, "/login", "")).toBe("signed out");
    expect(pageProblem(303, "http://localhost:3300/login?next=%2Frequests", "")).toBe("signed out");
    expect(pageProblem(307, "/forbidden", "")).toBe("forbidden");
    expect(pageProblem(302, "/portal", "")).toBe("redirected to /portal");
  });
  it("fails errors and pages without the account menu", () => {
    expect(pageProblem(500, null, page)).toBe("HTTP 500");
    expect(pageProblem(404, null, page)).toBe("HTTP 404");
    expect(pageProblem(200, null, "<form>Sign in</form>")).toBe("not a signed-in page");
  });
});

describe("timings", () => {
  it("takes nearest-rank percentiles", () => {
    const sorted = Array.from({ length: 100 }, (_, i) => i + 1);
    expect(percentile(sorted, 50)).toBe(50);
    expect(percentile(sorted, 95)).toBe(95);
    expect(percentile(sorted, 99)).toBe(99);
    expect(percentile([7], 95)).toBe(7);
    expect(percentile([], 95)).toBe(0);
  });

  it("times only the pages that worked, and counts the failures", () => {
    const s = stats([{ ms: 100, error: null }, { ms: 300, error: null }, { ms: 5, error: "HTTP 500" }, { ms: 200, error: null }]);
    expect(s).toEqual({ count: 4, errors: 1, p50: 200, p95: 300, p99: 300, max: 300 });
    expect(stats([])).toEqual({ count: 0, errors: 0, p50: 0, p95: 0, p99: 0, max: 0 });
  });

  it("sums each ramp step apart, leaving the writers out of the page timings", () => {
    const samples: Sample[] = [
      { step: 0, role: "technician", page: "Home", ms: 100, error: null },
      { step: 0, role: "requester", page: "Portal home", ms: 50, error: null },
      { step: 1, role: "technician", page: "Home", ms: 400, error: null },
      { step: 1, role: "writer", page: "Add a note to a request", ms: 2000, error: null },
    ];
    const steps = summariseSteps([{ people: 5, seconds: 10 }, { people: 10, seconds: 10 }], samples);
    expect(steps[0].pages.count).toBe(2);
    expect(steps[0].pagesPerSecond).toBe(0.2);
    expect(Object.keys(steps[0].byPage)).toEqual(["Home", "Portal home"]);
    expect(steps[1].pages).toMatchObject({ count: 1, p95: 400 });
    expect(writerStats(samples)).toEqual({ "Add a note to a request": { count: 1, errors: 0, p50: 2000, p95: 2000, p99: 2000, max: 2000 } });
  });

  it("reads a ramp, refusing steps that do not rise", () => {
    expect(parseRamp("10, 25,50")).toEqual([10, 25, 50]);
    expect(() => parseRamp("10,5")).toThrow(/must rise/);
    expect(() => parseRamp("10,x")).toThrow(/whole numbers/);
    expect(() => parseRamp("")).toThrow();
  });
});

const result = (overrides: Partial<LoadResult> = {}): LoadResult => {
  const quick = { count: 100, errors: 0, p50: 200, p95: 600, p99: 900, max: 1200 };
  return {
    startedAt: "2026-11-09T10:00:00.000Z",
    target: "http://localhost:3300",
    thinkMs: 10_000,
    technicianShare: 0.2,
    steps: [
      { people: 10, seconds: 120, pagesPerSecond: 1, pages: quick, byPage: { Home: quick } },
      { people: 25, seconds: 120, pagesPerSecond: 2.5, pages: { ...quick, p95: 1400 }, byPage: { Home: quick } },
      { people: 50, seconds: 120, pagesPerSecond: 4.8, pages: { ...quick, p95: 2600 }, byPage: { Home: { ...quick, p95: 2600 } } },
    ],
    writers: { count: 2, byFlow: { "Raise a request in the portal": { count: 10, errors: 0, p50: 1500, p95: 2500, p99: 2500, max: 2600 } } },
    mail: { injected: 20, processed: 20, ignored: 0, failed: 0, pending: 0, lag: { count: 20, errors: 0, p50: 30_000, p95: 70_000, p99: 80_000, max: 80_000 } },
    targets: DEFAULT_TARGETS,
    ...overrides,
  };
};

describe("the verdict", () => {
  it("finds where the pages stopped meeting the target", () => {
    const v = judge(result());
    expect(v.pass).toBe(false);
    expect(v.heldUpTo).toBe(25);
    expect(v.findings).toEqual(["At 50 people, 95 in 100 pages took up to 2.60 s (target 1.50 s)."]);
  });

  it("passes when every step, the writing and the mail meet their targets", () => {
    const r = result();
    r.steps = r.steps.slice(0, 2);
    expect(judge(r)).toEqual({ pass: true, findings: [], heldUpTo: 25 });
  });

  it("fails on too many failed pages, failed writing, and mail left waiting or slow", () => {
    const r = result();
    r.steps = [{ ...r.steps[0], pages: { ...r.steps[0].pages, errors: 5 } }];
    r.writers.byFlow["Add a note to a request"] = { count: 4, errors: 1, p50: 9000, p95: 9000, p99: 9000, max: 9000 };
    r.mail = { ...r.mail!, pending: 3, lag: { ...r.mail!.lag, p95: 400_000 } };
    const v = judge(r);
    expect(v.heldUpTo).toBe(0);
    expect(v.findings).toEqual([
      "At 10 people, 5.0% of pages failed (target under 1.0%).",
      '1 of 4 "Add a note to a request" attempts failed.',
      '"Add a note to a request" took up to 9.00 s for 95 in 100 (target 5.00 s).',
      "3 of 20 test mails were still waiting when the run ended (is the copy's worker running?).",
      "Mail took up to 400.0 s to become a request for 95 in 100 (target 180.0 s).",
    ]);
  });

  it("writes the report with the verdict first and the limits last", () => {
    const md = reportMarkdown(result());
    expect(md).toMatch(/^# Load test, 2026-11-09T10:00:00.000Z/);
    expect(md).toContain("**Did not pass.** The pages met their targets up to 25 people at once.");
    expect(md).toContain("| 50 | 120 | 4.8 | 100 | 0 | 200 | 2600 | 900 | 1200 |");
    expect(md).toContain("## Pages at 50 people");
    expect(md).toContain("## Writing (2 browsers)");
    expect(md).toContain("20 test mails were put in the incoming queue; 20 became requests");
    expect(md.indexOf("## Limits of this run")).toBeGreaterThan(md.indexOf("## Mail coming in"));
  });
});

describe("the command line", () => {
  it("reads the command and its options", () => {
    expect(parseOptions(["run", "--people", "20", "--writers=0", "--wipe"])).toEqual({ command: "run", values: { people: "20", writers: "0", wipe: true } });
    expect(() => parseOptions(["run", "extra"])).toThrow(/not understood/);
  });

  it("checks numbers against their bounds", () => {
    const o = parseOptions(["run", "--people", "0", "--think", "2.5"]);
    expect(() => numberOption(o, "people", 20, { min: 1, max: 10, whole: true })).toThrow("--people takes a whole number from 1 to 10.");
    expect(numberOption(o, "think", 10, { min: 0.2, max: 600 })).toBe(2.5);
    expect(numberOption(o, "absent", 7, { min: 0, max: 9 })).toBe(7);
  });

  it("makes one step by default, or a ramp, with the share of technicians the kit made", () => {
    const one = runSettings(parseOptions(["run"]), { technicians: 20, requesters: 80 });
    expect(one.steps).toEqual([{ people: 20, seconds: 300 }]);
    expect(one).toMatchObject({ thinkMs: 10_000, technicianShare: 0.2, mailPerMinute: 10, writers: 2, timeoutMs: 30_000, drainSeconds: 180, targets: DEFAULT_TARGETS });
    const ramp = runSettings(parseOptions(["run", "--ramp", "10,50", "--step-seconds", "60", "--mail-target-s", "120", "--technician-share", "0.5"]), { technicians: 1, requesters: 1 });
    expect(ramp.steps).toEqual([{ people: 10, seconds: 60 }, { people: 50, seconds: 60 }]);
    expect(ramp.targets.mailLagP95Ms).toBe(120_000);
    expect(ramp.technicianShare).toBe(0.5);
    expect(() => runSettings(parseOptions(["run", "--ramp", "10", "--people", "5"]), { technicians: 1, requesters: 1 })).toThrow(/either --people or --ramp/);
  });
});

describe("test mail and the copy's settings file", () => {
  it("writes a plain mail with a passing sender check and no line breaks smuggled into headers", () => {
    const src = testMailSource({ from: "load-req-0001@load.test", fromName: 'Load "R"', to: "desk@loadcopy.test", subject: "Help\r\nBcc: x@y.z", text: "Line 1\nLine 2", messageId: "m1@load.test", date: new Date("2026-11-09T10:00:00Z") });
    const lines = src.split("\r\n");
    expect(lines[0]).toBe("Authentication-Results: load.test; spf=pass smtp.mailfrom=load-req-0001@load.test; dkim=pass; dmarc=pass");
    expect(lines).toContain(`From: "Load 'R'" <load-req-0001@load.test>`);
    expect(lines).toContain("Subject: Help Bcc: x@y.z");
    expect(lines.filter((l) => l.startsWith("Bcc"))).toEqual([]);
    expect(lines).toContain("Date: Mon, 09 Nov 2026 10:00:00 GMT");
    expect(src.endsWith("Line 1\r\nLine 2\r\n")).toBe(true);
  });

  it("makes the copy's settings with its own secrets, and reads them back", () => {
    let n = 0;
    const text = loadEnvFile({ password: () => `pw${++n}`, key: () => "a2V5" });
    const env = parseEnvFile(text);
    expect(env.POSTGRES_PASSWORD).toBe("pw1");
    expect(env.DATABASE_URL).toBe("postgresql://servicedesk:pw1@db:5432/servicedesk?schema=public");
    expect(env.LOAD_HOST_DATABASE_URL).toBe("postgresql://servicedesk:pw1@127.0.0.1:55433/servicedesk?schema=public");
    expect(env.LOAD_TARGET).toBe("http://localhost:3300");
    expect(env.SETTINGS_SECRET_KEY).toBe("a2V5");
    expect(env.SEED_ADMIN_PASSWORD).toBe("pw2Aa1!");
    // The copy's administrator is not one of the kit's people, whom clean-up removes.
    expect(env.SEED_ADMIN_EMAIL.endsWith("@load.test")).toBe(false);
  });

  it("reads settings files with comments, quotes and blank lines", () => {
    expect(parseEnvFile('# note\n\nA="1"\nB=\'two\'\nC=3=4\n  D = x \nbad line\n')).toEqual({ A: "1", B: "two", C: "3=4", D: "x" });
  });
});
