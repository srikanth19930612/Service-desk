// Phase 387: what stands out on the Helpdesk dashboard, in sentences ("Overdue requests up 40%
// on the 7 days before"), and the alert levels an administrator sets in Setup > Dashboards
// (a number crossing one shows as an alert on the dashboard). Pure: the widget gathers the
// figures within the viewer's scope and these rules decide what to say.
import { z } from "zod";
import { formatNumber, type Kpi } from "./kpis";

export type InsightTone = "bad" | "good" | "info";
export type Insight = { key: string; tone: InsightTone; text: string; href?: string };

/** How big a change has to be before it is called out. */
export const RULES = {
  /** Overdue (and backlog) up by at least this share, and at least this many now. */
  overdueRise: 0.25,
  overdueMin: 3,
  /** Within target moved by at least this many points. */
  slaPoints: 10,
  /** Median time to resolve up by at least this share. */
  resolutionRise: 0.5,
  /** Today's intake at least this many times a usual same weekday, and at least this many. */
  busyDay: 1.5,
  busyDayMin: 5,
  /** A technician carrying at least this many times the team's average open load. */
  heavyLoad: 2,
  heavyLoadMin: 5,
  /** A category at least doubling, with at least this many in the period. */
  categoryRise: 2,
  categoryMin: 5,
  /** Open requests raised before today that still have no technician. */
  waitingMin: 3,
} as const;

export type InsightFigures = {
  kpis: Kpi[];
  /** "the 7 days before"; null when the dashboard compares with nothing. */
  compareName: string | null;
  /** Today's intake so far against a usual same weekday; `href` lists today's requests. */
  today: { received: number; usual: number; weekday: string; href: string } | null;
  workload: { name: string; open: number; ratio: number; href: string }[];
  average: number;
  categories: { name: string; current: number; previous: number; href: string }[];
  /** Open requests raised before today with no technician (calendar days, so the list matches). */
  waitingOverADay: { count: number; href: string };
  hrefs: Partial<Record<Kpi["key"], string>>;
};

const pct = (a: number, b: number) => Math.round(((a - b) / b) * 100);
const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** At most five call-outs, bad news first. */
export function insightsOf(f: InsightFigures): Insight[] {
  const out: Insight[] = [];
  const k = Object.fromEntries(f.kpis.map((x) => [x.key, x])) as Record<Kpi["key"], Kpi>;
  const vs = f.compareName;

  if (vs) {
    for (const key of ["overdue", "backlog"] as const) {
      const x = k[key];
      if (x?.value != null && x.previous && x.value >= RULES.overdueMin && (x.value - x.previous) / x.previous >= RULES.overdueRise) {
        out.push({ key, tone: "bad", text: `${key === "overdue" ? "Overdue requests" : "The open backlog"} up ${pct(x.value, x.previous)}% on ${vs}: ${x.value} now against ${x.previous}.`, href: f.hrefs[key] });
      }
    }
    const sla = k["sla-met"];
    if (sla?.value != null && sla.previous != null && Math.abs(sla.value - sla.previous) >= RULES.slaPoints) {
      const down = sla.value < sla.previous;
      out.push({ key: "sla-met", tone: down ? "bad" : "good", text: `Resolved within target ${down ? "fell" : "rose"} to ${formatNumber(sla.value, "percent")} from ${formatNumber(sla.previous, "percent")} in ${vs}.`, href: f.hrefs["sla-met"] });
    }
    const time = k["resolution-time"];
    if (time?.value != null && time.previous && (time.value - time.previous) / time.previous >= RULES.resolutionRise) {
      out.push({ key: "resolution-time", tone: "bad", text: `Requests take longer to resolve: ${formatNumber(time.value, "hours")} at the median, against ${formatNumber(time.previous, "hours")} in ${vs}.`, href: f.hrefs["resolution-time"] });
    }
  }
  if (f.today && f.today.usual > 0 && f.today.received >= RULES.busyDayMin && f.today.received >= f.today.usual * RULES.busyDay) {
    const times = Math.round((f.today.received / f.today.usual) * 10) / 10;
    out.push({ key: "busy-day", tone: "info", text: `A busy day: ${plural(f.today.received, "request")} so far, ${times}× a usual ${f.today.weekday} (about ${Math.round(f.today.usual)}).`, href: f.today.href });
  }
  if (f.workload.length >= 2) {
    const heavy = f.workload.filter((w) => w.ratio >= RULES.heavyLoad && w.open >= RULES.heavyLoadMin).slice(0, 2);
    for (const w of heavy) out.push({ key: `load-${w.name}`, tone: "bad", text: `${w.name} has ${w.ratio}× the team's average open load: ${w.open} against ${f.average}.`, href: w.href });
  }
  if (f.waitingOverADay.count >= RULES.waitingMin) {
    out.push({ key: "waiting", tone: "bad", text: `${plural(f.waitingOverADay.count, "request")} raised before today still ${f.waitingOverADay.count === 1 ? "has" : "have"} no technician.`, href: f.waitingOverADay.href });
  }
  if (vs) {
    const rising = f.categories
      .filter((c) => c.current >= RULES.categoryMin && c.current >= Math.max(1, c.previous) * RULES.categoryRise)
      .sort((a, b) => b.current / Math.max(1, b.previous) - a.current / Math.max(1, a.previous))
      .slice(0, 1);
    for (const c of rising) out.push({ key: `category-${c.name}`, tone: "info", text: `More ${c.name} requests: ${c.current} against ${c.previous} in ${vs}.`, href: c.href });
  }
  const order: Record<InsightTone, number> = { bad: 0, info: 1, good: 2 };
  return out.sort((a, b) => order[a.tone] - order[b.tone]).slice(0, 5);
}

// ---------------------------------------------------------------- Alert levels

/** The numbers an administrator may set an alert level on, and which way crossing it is. */
export const ALERT_METRICS = {
  overdue: { label: "Overdue requests", above: true, unit: "count" },
  unassigned: { label: "Unassigned open requests", above: true, unit: "count" },
  backlog: { label: "Open backlog", above: true, unit: "count" },
  receivedToday: { label: "Requests received today", above: true, unit: "count" },
  withinTarget: { label: "Resolved within target (last 7 days)", above: false, unit: "percent" },
} as const;
export type AlertMetric = keyof typeof ALERT_METRICS;
export const ALERT_KEYS = Object.keys(ALERT_METRICS) as AlertMetric[];

/** The stored levels: a number per metric, or absent for none. */
export const alertLevelsSchema = z
  .object({
    overdue: z.number().int().min(1).max(1_000_000).optional(),
    unassigned: z.number().int().min(1).max(1_000_000).optional(),
    backlog: z.number().int().min(1).max(1_000_000).optional(),
    receivedToday: z.number().int().min(1).max(1_000_000).optional(),
    withinTarget: z.number().min(1).max(100).optional(),
  })
  .default({});
export type AlertLevels = z.infer<typeof alertLevelsSchema>;

/** Levels from the Setup form: blank fields set none; anything else must be a whole number in range. */
export function alertLevelsFromForm(get: (name: string) => string | null): { levels: AlertLevels } | { error: string } {
  const levels: AlertLevels = {};
  for (const key of ALERT_KEYS) {
    const raw = (get(key) ?? "").trim();
    if (!raw) continue;
    const n = Number(raw);
    const max = ALERT_METRICS[key].unit === "percent" ? 100 : 1_000_000;
    if (!/^\d+$/.test(raw) || n < 1 || n > max) return { error: `${ALERT_METRICS[key].label}: enter a whole number from 1 to ${max.toLocaleString("en-GB")}, or leave it blank.` };
    levels[key] = n;
  }
  return { levels };
}

export type CrossedAlert = { metric: AlertMetric; value: number; level: number; text: string };

/** The levels the figures have crossed (at or past them), in the metrics' order. */
export function crossedAlerts(levels: AlertLevels, values: Partial<Record<AlertMetric, number | null>>): CrossedAlert[] {
  const out: CrossedAlert[] = [];
  for (const metric of ALERT_KEYS) {
    const level = levels[metric];
    const value = values[metric];
    if (level === undefined || value === null || value === undefined) continue;
    const def = ALERT_METRICS[metric];
    const crossed = def.above ? value >= level : value < level;
    if (!crossed) continue;
    const shown = def.unit === "percent" ? formatNumber(value, "percent") : String(value);
    const lvl = def.unit === "percent" ? `${level}%` : String(level);
    out.push({ metric, value, level, text: def.above ? `${def.label}: ${shown}, at or above the alert level of ${lvl}.` : `${def.label}: ${shown}, below the alert level of ${lvl}.` });
  }
  return out;
}
