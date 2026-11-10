// Phase 167: the load test kit's pure parts. What each simulated person opens, how long they pause,
// how the timings are summed up and judged, the test mail, the report and the copy's settings
// file. The network and database work lives in kit.ts and scripts/load. Pure.

export type LoadRole = "technician" | "requester";

/** What a simulated person can open: the requests they may see, and words to search for. */
export type PageContext = { requestNumbers: readonly number[]; words: readonly string[] };

export type PageSpec = {
  name: string;
  weight: number;
  /** Only for people who have requests to open. */
  needsRequests?: boolean;
  path: (ctx: PageContext, rand: () => number) => string;
};

const pick = <T>(list: readonly T[], rand: () => number): T | null => (list.length ? list[Math.min(list.length - 1, Math.floor(rand() * list.length))] : null);

/** A technician's day: mostly the request list and single requests, now and then the rest. */
export const TECHNICIAN_PAGES: readonly PageSpec[] = [
  { name: "Home", weight: 15, path: () => "/" },
  { name: "Request list", weight: 30, path: () => "/requests" },
  { name: "Request", weight: 30, needsRequests: true, path: (c, r) => `/requests/${pick(c.requestNumbers, r)}` },
  { name: "Request search", weight: 10, path: (c, r) => `/requests?q=${encodeURIComponent(pick(c.words, r) ?? "printer")}` },
  { name: "Solutions", weight: 5, path: () => "/solutions" },
  { name: "Assets", weight: 5, path: () => "/assets" },
  { name: "Reports", weight: 5, path: () => "/reports" },
];

/** A requester's visit to the portal: home, their requests, one of them, the catalog. */
export const REQUESTER_PAGES: readonly PageSpec[] = [
  { name: "Portal home", weight: 30, path: () => "/portal" },
  { name: "My requests", weight: 30, path: () => "/portal/requests" },
  { name: "My request", weight: 25, needsRequests: true, path: (c, r) => `/portal/requests/${pick(c.requestNumbers, r)}` },
  { name: "Catalog", weight: 10, path: () => "/portal/catalog" },
  { name: "Portal solutions", weight: 5, path: () => "/portal/solutions" },
];

export const pagesFor = (role: LoadRole) => (role === "technician" ? TECHNICIAN_PAGES : REQUESTER_PAGES);

/** One item by weight; `rand` is in [0, 1). */
export function pickWeighted<T extends { weight: number }>(items: readonly T[], rand: () => number): T {
  const total = items.reduce((s, i) => s + i.weight, 0);
  let x = rand() * total;
  for (const item of items) {
    x -= item.weight;
    if (x < 0) return item;
  }
  return items[items.length - 1];
}

/** The next page to open: by weight, skipping pages this person has nothing to open on. */
export function nextPage(role: LoadRole, ctx: PageContext, rand: () => number): { name: string; path: string } {
  const chosen = pickWeighted(pagesFor(role).filter((p) => !p.needsRequests || ctx.requestNumbers.length), rand);
  return { name: chosen.name, path: chosen.path(ctx, rand) };
}

/** A person's pause between pages: around the mean, from half to one and a half times it. */
export const thinkMs = (meanMs: number, rand: () => number) => Math.round(meanMs * (0.5 + rand()));

/**
 * Whether the n-th person (from 0) is a technician, keeping the share as people are added: with a
 * share of 0.2, every fifth person is a technician however far the ramp has gone.
 */
export const isTechnician = (index: number, share: number) => Math.round((index + 1) * share) > Math.round(index * share);

/** Only pages a signed-in person sees carry the account menu; the sign-in page does not. */
export const SIGNED_IN_MARK = 'aria-label="Account menu"';

const pathOf = (location: string) => {
  try {
    return new URL(location, "http://x").pathname;
  } catch {
    return location;
  }
};

/**
 * What went wrong with a page, or null when it is a real signed-in page. A redirect to the
 * sign-in page is a failure, never a fast success: a lost session must not pass the test.
 */
export function pageProblem(status: number, location: string | null, body: string): string | null {
  if (status >= 300 && status < 400) {
    const to = pathOf(location ?? "");
    if (to === "/login" || to.startsWith("/login/")) return "signed out";
    if (to.startsWith("/forbidden")) return "forbidden";
    return `redirected to ${to || "nowhere"}`;
  }
  if (status !== 200) return `HTTP ${status}`;
  if (!body.includes(SIGNED_IN_MARK)) return "not a signed-in page";
  return null;
}

// ---------------------------------------------------------------------------
// Timings
// ---------------------------------------------------------------------------

export type Sample = {
  /** The ramp step it was taken in (from 0). */
  step: number;
  role: LoadRole | "writer";
  page: string;
  ms: number;
  error: string | null;
};

export type Stats = { count: number; errors: number; p50: number; p95: number; p99: number; max: number };

/** Nearest-rank percentile of ascending numbers; 0 for none. */
export function percentile(sorted: readonly number[], p: number): number {
  if (!sorted.length) return 0;
  const rank = Math.ceil((p / 100) * sorted.length);
  return sorted[Math.min(sorted.length - 1, Math.max(0, rank - 1))];
}

/** Count, failures and the times of the pages that worked (a quick error page must not flatter them). */
export function stats(samples: readonly Pick<Sample, "ms" | "error">[]): Stats {
  const ok = samples.filter((s) => !s.error).map((s) => s.ms).sort((a, b) => a - b);
  return {
    count: samples.length,
    errors: samples.length - ok.length,
    p50: percentile(ok, 50),
    p95: percentile(ok, 95),
    p99: percentile(ok, 99),
    max: ok.length ? ok[ok.length - 1] : 0,
  };
}

export const errorRate = (s: Stats) => (s.count ? s.errors / s.count : 0);

export type StepPlan = { people: number; seconds: number };

/** "10,25,50" for a ramp; each number must be a whole number of people above zero, rising. */
export function parseRamp(text: string): number[] {
  const steps = text.split(",").map((s) => s.trim()).filter(Boolean).map(Number);
  if (!steps.length || steps.some((n) => !Number.isInteger(n) || n < 1)) throw new Error(`--ramp takes whole numbers of people, like 10,25,50 (got "${text}").`);
  if (steps.some((n, i) => i > 0 && n <= steps[i - 1])) throw new Error("--ramp must rise: each step has more people than the one before.");
  return steps;
}

export type StepResult = StepPlan & { pagesPerSecond: number; pages: Stats; byPage: Record<string, Stats> };

/** Each step's page timings (writers' timings are reported apart). */
export function summariseSteps(plan: readonly StepPlan[], samples: readonly Sample[]): StepResult[] {
  return plan.map((step, i) => {
    const mine = samples.filter((s) => s.step === i && s.role !== "writer");
    const byPage: Record<string, Stats> = {};
    for (const name of [...new Set(mine.map((s) => s.page))].sort()) byPage[name] = stats(mine.filter((s) => s.page === name));
    return { ...step, pagesPerSecond: step.seconds ? Math.round((mine.length / step.seconds) * 10) / 10 : 0, pages: stats(mine), byPage };
  });
}

// ---------------------------------------------------------------------------
// Verdict
// ---------------------------------------------------------------------------

export type Targets = { pageP95Ms: number; maxErrorRate: number; mailLagP95Ms: number; writeP95Ms: number };

/** Pages within 1.5 s for 95 in 100, under 1 in 100 failing, mail turned into requests within 3 minutes. */
export const DEFAULT_TARGETS: Targets = { pageP95Ms: 1500, maxErrorRate: 0.01, mailLagP95Ms: 180_000, writeP95Ms: 5000 };

export type MailResult = { injected: number; processed: number; ignored: number; failed: number; pending: number; lag: Stats };

export type LoadResult = {
  startedAt: string;
  target: string;
  thinkMs: number;
  technicianShare: number;
  steps: StepResult[];
  writers: { count: number; byFlow: Record<string, Stats> };
  mail: MailResult | null;
  targets: Targets;
};

export type Verdict = {
  pass: boolean;
  findings: string[];
  /** The most people at once that met the page targets, or 0 when even the first step missed. */
  heldUpTo: number;
};

const sec = (ms: number) => `${(ms / 1000).toFixed(ms < 10_000 ? 2 : 1)} s`;
const pct = (x: number) => `${(x * 100).toFixed(x && x < 0.01 ? 2 : 1)}%`;

export function judge(r: LoadResult): Verdict {
  const findings: string[] = [];
  let heldUpTo = 0;
  let broke = false;
  for (const s of r.steps) {
    const slow = s.pages.p95 > r.targets.pageP95Ms;
    const failing = errorRate(s.pages) > r.targets.maxErrorRate;
    if (!slow && !failing && !broke) heldUpTo = s.people;
    else if (!broke) {
      broke = true;
      if (slow) findings.push(`At ${s.people} people, 95 in 100 pages took up to ${sec(s.pages.p95)} (target ${sec(r.targets.pageP95Ms)}).`);
      if (failing) findings.push(`At ${s.people} people, ${pct(errorRate(s.pages))} of pages failed (target under ${pct(r.targets.maxErrorRate)}).`);
    }
    if (!s.pages.count) findings.push(`No pages were opened in the step with ${s.people} people.`);
  }
  for (const [flow, st] of Object.entries(r.writers.byFlow)) {
    if (st.errors) findings.push(`${st.errors} of ${st.count} "${flow}" attempts failed.`);
    if (st.count > st.errors && st.p95 > r.targets.writeP95Ms) findings.push(`"${flow}" took up to ${sec(st.p95)} for 95 in 100 (target ${sec(r.targets.writeP95Ms)}).`);
  }
  if (r.mail) {
    if (r.mail.pending) findings.push(`${r.mail.pending} of ${r.mail.injected} test mails were still waiting when the run ended (is the copy's worker running?).`);
    if (r.mail.failed) findings.push(`${r.mail.failed} test mails failed to become requests.`);
    if (r.mail.lag.count && r.mail.lag.p95 > r.targets.mailLagP95Ms) findings.push(`Mail took up to ${sec(r.mail.lag.p95)} to become a request for 95 in 100 (target ${sec(r.targets.mailLagP95Ms)}).`);
  }
  return { pass: findings.length === 0, findings, heldUpTo };
}

// ---------------------------------------------------------------------------
// Report
// ---------------------------------------------------------------------------

const row = (cells: (string | number)[]) => `| ${cells.join(" | ")} |`;
const ms = (n: number) => `${Math.round(n)}`;

/** The run as a Markdown page: verdict first, then the steps, the pages, writing and mail. */
export function reportMarkdown(r: LoadResult, v: Verdict = judge(r)): string {
  const lines: string[] = [];
  lines.push(`# Load test, ${r.startedAt}`, "");
  lines.push(`Target ${r.target}. Each person pauses about ${sec(r.thinkMs)} between pages; ${Math.round(r.technicianShare * 100)} in 100 are technicians.`, "");
  lines.push(`**${v.pass ? "Passed" : "Did not pass"}.** ${v.heldUpTo ? `The pages met their targets up to ${v.heldUpTo} people at once.` : "The pages missed their targets from the first step."}`, "");
  for (const f of v.findings) lines.push(`- ${f}`);
  if (v.findings.length) lines.push("");
  lines.push(
    `Targets: 95 in 100 pages within ${sec(r.targets.pageP95Ms)}, under ${pct(r.targets.maxErrorRate)} failing, writing within ${sec(r.targets.writeP95Ms)}, mail into a request within ${sec(r.targets.mailLagP95Ms)}.`,
    "",
  );

  lines.push("## Steps", "", row(["People at once", "Seconds", "Pages a second", "Pages", "Failed", "Median ms", "95 in 100 ms", "99 in 100 ms", "Slowest ms"]), row(Array(9).fill("---")));
  for (const s of r.steps) lines.push(row([s.people, s.seconds, s.pagesPerSecond, s.pages.count, s.pages.errors, ms(s.pages.p50), ms(s.pages.p95), ms(s.pages.p99), ms(s.pages.max)]));
  lines.push("");

  const last = r.steps[r.steps.length - 1];
  if (last) {
    lines.push(`## Pages at ${last.people} people`, "", row(["Page", "Opened", "Failed", "Median ms", "95 in 100 ms", "Slowest ms"]), row(Array(6).fill("---")));
    for (const [name, s] of Object.entries(last.byPage)) lines.push(row([name, s.count, s.errors, ms(s.p50), ms(s.p95), ms(s.max)]));
    lines.push("");
  }

  if (r.writers.count) {
    lines.push(`## Writing (${r.writers.count} browser${r.writers.count === 1 ? "" : "s"})`, "", row(["Action", "Done", "Failed", "Median ms", "95 in 100 ms", "Slowest ms"]), row(Array(6).fill("---")));
    for (const [flow, s] of Object.entries(r.writers.byFlow)) lines.push(row([flow, s.count, s.errors, ms(s.p50), ms(s.p95), ms(s.max)]));
    lines.push("");
  }

  if (r.mail) {
    const m = r.mail;
    lines.push("## Mail coming in", "");
    lines.push(`${m.injected} test mails were put in the incoming queue; ${m.processed} became requests, ${m.ignored} were ignored, ${m.failed} failed and ${m.pending} were still waiting at the end.`);
    if (m.lag.count) lines.push(`From arriving to being a request: median ${sec(m.lag.p50)}, 95 in 100 within ${sec(m.lag.p95)}, slowest ${sec(m.lag.max)}.`);
    lines.push("");
  }

  lines.push(
    "## Limits of this run",
    "",
    "- The pages were opened the way a browser first opens them (the whole page from the server); moving between pages inside an open browser costs less.",
    "- When the test runs on the same machine as the copy, both share its processors; a separate machine gives truer numbers.",
    "- The worker turns at most 50 mails into requests a minute; more than that waits for the next minute.",
    "- The copy has no outgoing mail server, so its notifications fail instead of being sent; the copy's status page will say so.",
    "",
  );
  return lines.join("\n");
}

// ---------------------------------------------------------------------------
// Command line
// ---------------------------------------------------------------------------

export type Options = { command: string | null; values: Record<string, string | true> };

/** `up`, `run --people 20 --writers=2 --dry` and the like: the first plain word is the command. */
export function parseOptions(argv: readonly string[]): Options {
  const values: Record<string, string | true> = {};
  let command: string | null = null;
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a.startsWith("--")) {
      const eq = a.indexOf("=");
      if (eq > 2) values[a.slice(2, eq)] = a.slice(eq + 1);
      else if (i + 1 < argv.length && !argv[i + 1].startsWith("--")) values[a.slice(2)] = argv[++i];
      else values[a.slice(2)] = true;
    } else if (command === null) command = a;
    else throw new Error(`"${a}" is not understood; options start with --.`);
  }
  return { command, values };
}

/** A number option within bounds, or its default when it is not given. */
export function numberOption(o: Options, name: string, fallback: number, bounds: { min: number; max: number; whole?: boolean }): number {
  const raw = o.values[name];
  if (raw === undefined) return fallback;
  const n = Number(raw);
  if (raw === true || !Number.isFinite(n) || n < bounds.min || n > bounds.max || (bounds.whole && !Number.isInteger(n))) {
    throw new Error(`--${name} takes ${bounds.whole ? "a whole number" : "a number"} from ${bounds.min} to ${bounds.max}.`);
  }
  return n;
}

export type RunSettings = {
  steps: StepPlan[];
  thinkMs: number;
  technicianShare: number;
  mailPerMinute: number;
  writers: number;
  timeoutMs: number;
  drainSeconds: number;
  targets: Targets;
};

/**
 * The run's settings from the options: one step of --people for --seconds, or a --ramp of steps of
 * --step-seconds each. The technicians' share defaults to the share among the people the kit made.
 */
export function runSettings(o: Options, made: { technicians: number; requesters: number }): RunSettings {
  const ramp = typeof o.values.ramp === "string" ? parseRamp(o.values.ramp) : null;
  if (o.values.ramp === true) throw new Error("--ramp takes the steps, like --ramp 10,25,50.");
  if (ramp && o.values.people !== undefined) throw new Error("Give either --people or --ramp, not both.");
  const steps = ramp
    ? ramp.map((people) => ({ people, seconds: numberOption(o, "step-seconds", 120, { min: 10, max: 3600, whole: true }) }))
    : [{ people: numberOption(o, "people", 20, { min: 1, max: 5000, whole: true }), seconds: numberOption(o, "seconds", 300, { min: 10, max: 86_400, whole: true }) }];
  const madeShare = made.technicians + made.requesters ? made.technicians / (made.technicians + made.requesters) : 0.2;
  return {
    steps,
    thinkMs: numberOption(o, "think", 10, { min: 0.2, max: 600 }) * 1000,
    technicianShare: numberOption(o, "technician-share", Math.round(madeShare * 100) / 100, { min: 0, max: 1 }),
    mailPerMinute: numberOption(o, "mail-per-minute", 10, { min: 0, max: 600 }),
    writers: numberOption(o, "writers", 2, { min: 0, max: 20, whole: true }),
    timeoutMs: numberOption(o, "timeout", 30, { min: 1, max: 300 }) * 1000,
    drainSeconds: numberOption(o, "drain", 180, { min: 0, max: 3600, whole: true }),
    targets: {
      pageP95Ms: numberOption(o, "page-target-ms", DEFAULT_TARGETS.pageP95Ms, { min: 50, max: 600_000, whole: true }),
      maxErrorRate: numberOption(o, "error-target", DEFAULT_TARGETS.maxErrorRate, { min: 0, max: 1 }),
      mailLagP95Ms: numberOption(o, "mail-target-s", DEFAULT_TARGETS.mailLagP95Ms / 1000, { min: 1, max: 86_400 }) * 1000,
      writeP95Ms: numberOption(o, "write-target-ms", DEFAULT_TARGETS.writeP95Ms, { min: 50, max: 600_000, whole: true }),
    },
  };
}

/** Writers' timings by action. */
export function writerStats(samples: readonly Sample[]): Record<string, Stats> {
  const mine = samples.filter((s) => s.role === "writer");
  const out: Record<string, Stats> = {};
  for (const flow of [...new Set(mine.map((s) => s.page))].sort()) out[flow] = stats(mine.filter((s) => s.page === flow));
  return out;
}

// ---------------------------------------------------------------------------
// Test mail and the copy's settings file
// ---------------------------------------------------------------------------

/**
 * A plain-text mail as the support mailbox would receive it, with a passing sender check from
 * the receiving server (so the desk's sender check lets it through).
 */
export function testMailSource(m: { from: string; fromName: string; to: string; subject: string; text: string; messageId: string; date: Date }): string {
  const clean = (s: string) => s.replace(/[\r\n]+/g, " ");
  return [
    `Authentication-Results: load.test; spf=pass smtp.mailfrom=${clean(m.from)}; dkim=pass; dmarc=pass`,
    `From: "${clean(m.fromName).replace(/"/g, "'")}" <${clean(m.from)}>`,
    `To: ${clean(m.to)}`,
    `Subject: ${clean(m.subject)}`,
    `Message-ID: <${clean(m.messageId)}>`,
    `Date: ${m.date.toUTCString()}`,
    "MIME-Version: 1.0",
    "Content-Type: text/plain; charset=utf-8",
    "Content-Transfer-Encoding: 8bit",
    "",
    m.text.replace(/\r?\n/g, "\r\n"),
    "",
  ].join("\r\n");
}

/** KEY=value lines (quotes removed, comments and blanks skipped). */
export function parseEnvFile(text: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith("#")) continue;
    const eq = line.indexOf("=");
    if (eq < 1) continue;
    const key = line.slice(0, eq).trim();
    let value = line.slice(eq + 1).trim();
    if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) value = value.slice(1, -1);
    out[key] = value;
  }
  return out;
}

export const LOAD_WEB_PORT = 3300;
export const LOAD_DB_PORT = 55433;

/**
 * The copy's settings file, made once with fresh secrets (never printed). The containers reach
 * the database as `db`; the kit on this machine uses the port published on 127.0.0.1 only.
 */
export function loadEnvFile(secret: { password: () => string; key: () => string }): string {
  // Passwords sit inside connection addresses, so they are URL-safe; the key is 32 bytes in base64.
  const dbPassword = secret.password();
  return [
    "# The load test copy's settings (Phase 167), made by `npm run load -- up`. Never commit it.",
    "# It holds the copy's own secrets, not production's.",
    `POSTGRES_PASSWORD="${dbPassword}"`,
    `DATABASE_URL="postgresql://servicedesk:${dbPassword}@db:5432/servicedesk?schema=public"`,
    `LOAD_HOST_DATABASE_URL="postgresql://servicedesk:${dbPassword}@127.0.0.1:${LOAD_DB_PORT}/servicedesk?schema=public"`,
    `LOAD_TARGET="http://localhost:${LOAD_WEB_PORT}"`,
    `APP_URL="http://localhost:${LOAD_WEB_PORT}"`,
    'APP_TIME_ZONE="Asia/Kolkata"',
    'TZ="Asia/Kolkata"',
    'TRUSTED_PROXY_COUNT="0"',
    `SETTINGS_SECRET_KEY="${secret.key()}"`,
    // Not under @load.test: the kit's clean-up removes those people, and this one runs the copy.
    'SEED_ADMIN_EMAIL="admin@loadcopy.test"',
    `SEED_ADMIN_PASSWORD="${secret.password()}Aa1!"`,
    "",
  ].join("\n");
}
