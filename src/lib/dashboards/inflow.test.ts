// Phase 406: the request inflow's three windows, and the list's reading of the rolling one.
import { DateTime } from "luxon";
import { describe, expect, it } from "vitest";
import { parseListParams } from "@/lib/requests/queries";
import { CREATED_LAST_24_HOURS, inflowWindows, last24Hours } from "./inflow";
import { lastDays } from "./kpis";

const ZONE = "Europe/Berlin";
const now = DateTime.fromISO("2026-12-23T15:30:00", { zone: ZONE }).toJSDate();
const at = (iso: string) => DateTime.fromISO(iso, { zone: ZONE }).toJSDate();
/** Whether a moment falls in a window, as the database reads the condition. */
const within = (d: Date, w: { gte: Date; lt?: Date }) => d >= w.gte && (!w.lt || d < w.lt);

describe("request inflow (Phase 406)", () => {
  it("counts back 24 hours from the clock it is handed, not from the start of a day", () => {
    const w = last24Hours(now);
    expect(w.gte.toISOString()).toBe(at("2026-12-22T15:30:00").toISOString());
    expect(within(at("2026-12-22T15:30:00"), w)).toBe(true);
    expect(within(at("2026-12-22T15:29:59"), w)).toBe(false);
    // Another clock, another window: the list and the widget each pass their own.
    expect(last24Hours(at("2026-12-24T00:00:00")).gte.toISOString()).toBe(at("2026-12-23T00:00:00").toISOString());
  });

  it("gives the three windows in order, each with words of its own", () => {
    const windows = inflowWindows(now, ZONE);
    expect(windows.map((w) => w.key)).toEqual(["24h", "7d", "30d"]);
    expect(windows.map((w) => w.label)).toEqual(["Received in the last 24 hours", "Received in the last 7 days", "Received in the last 30 days"]);
    expect(windows[0].period).toBeNull();
    expect(windows[0].createdAt).toEqual(last24Hours(now));
  });

  it("takes the 7 and 30 days from the key numbers' own periods: whole days, today so far as the last", () => {
    const [, week, month] = inflowWindows(now, ZONE);
    for (const [w, n] of [[week, 7], [month, 30]] as const) {
      const own = lastDays(n, now, ZONE);
      expect([w.period!.from.toISO(), w.period!.to.toISO()], w.key).toEqual([own.from.toISO(), own.to.toISO()]);
    }
    expect(week.createdAt).toEqual({ gte: at("2026-12-17T00:00:00"), lt: now });
    expect(month.createdAt).toEqual({ gte: at("2026-11-24T00:00:00"), lt: now });
    // The first minute of the seventh day back counts; the minute before does not.
    expect(within(at("2026-12-17T00:00:00"), week.createdAt)).toBe(true);
    expect(within(at("2026-12-16T23:59:59"), week.createdAt)).toBe(false);
  });

  it("follows the desk's time zone across a change of clocks", () => {
    // 29 March 2026: clocks go forward in Berlin. Seven days back still starts at a midnight there.
    const spring = DateTime.fromISO("2026-03-30T09:00:00", { zone: ZONE }).toJSDate();
    const [day, week] = inflowWindows(spring, ZONE);
    expect(week.createdAt.gte.toISOString()).toBe(at("2026-03-24T00:00:00").toISOString());
    // The rolling day is 24 hours on the clock, whatever the calendar did.
    expect(spring.getTime() - day.createdAt.gte.getTime()).toBe(24 * 3_600_000);
  });

  it("is read by the list for 'created' only", () => {
    expect(parseListParams({ created: CREATED_LAST_24_HOURS }).created).toBe(CREATED_LAST_24_HOURS);
    // Days and spans of days read as before.
    expect(parseListParams({ created: "2026-12-01" }).created).toBe("2026-12-01");
    expect(parseListParams({ created: "2026-12-01..2026-12-07" }).created).toBe("2026-12-01..2026-12-07");
    // Anything else is no filter: no other words, no span with it, no other case.
    for (const v of ["last_7_days", "LAST_24_HOURS", "last_24_hours..2026-12-07", "2026-12-01..last_24_hours", " last_24_hours", "today"]) expect(parseListParams({ created: v }).created, v).toBe("");
    // "Completed" and "due" share the day reader and would build no date from it.
    const other = parseListParams({ completed: CREATED_LAST_24_HOURS, due: CREATED_LAST_24_HOURS });
    expect([other.completed, other.due, other.created]).toEqual(["", "", ""]);
  });
});
