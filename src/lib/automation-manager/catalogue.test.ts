// Phase 513: the ready-made automations and when their lists go out. Pure.
import { describe, expect, it } from "vitest";
import type { BusinessCalendar } from "@/lib/requests/business-hours";
import { AUTOMATION_KINDS, cleanParams, cleanRecipients, kindOf, paramErrors } from "./catalogue";
import { isDue, lastSlot, nextSlot } from "./schedule";

const ending = kindOf("contract.ending")!;
const summary = kindOf("summary.daily")!;
const ended = kindOf("contract.ended")!;

describe("the ready-made automations", () => {
  it("each have settings that can be saved as they come, somebody to tell, and words for the list", () => {
    expect(new Set(AUTOMATION_KINDS.map((k) => k.key)).size).toBe(AUTOMATION_KINDS.length);
    for (const k of AUTOMATION_KINDS) {
      expect(paramErrors(k, k.defaults), k.key).toEqual({});
      expect(cleanParams(k, cleanParams(k, k.defaults)), k.key).toEqual(cleanParams(k, k.defaults));
      for (const [name, v] of Object.entries(k.defaults)) expect([cleanParams(k, k.defaults)[name]].flat().sort(), `${k.key} ${name}`).toEqual([v].flat().sort());
      expect(cleanRecipients(k, k.defaultRecipients), k.key).toEqual(k.defaultRecipients);
      expect(k.defaultRecipients.length, k.key).toBeGreaterThan(0);
      expect(k.says(k.defaults), k.key).not.toMatch(/undefined|null|^\W|\s{2}/);
    }
  });

  it("tell management from the first escalation unless someone says otherwise", () => {
    const k = kindOf("escalation.raised")!;
    expect(k.defaults.from).toBe("1");
    expect(k.defaultRecipients).toEqual(["management"]);
    expect(k.says(k.defaults)).toBe("From the first escalation, at once, with the whole conversation");
  });

  it("offer no way to mail a customer", () => {
    for (const k of AUTOMATION_KINDS) for (const r of k.recipients) expect(["owner", "renewalOwner", "accountManager", "technician", "manager", "group", "management"]).toContain(r);
    expect(cleanRecipients(ending, ["requester", "customer", "someone@example.com", "user:", "user:abc123", "owner", "owner"])).toEqual(["user:abc123", "owner"]);
  });

  it("fall back to the usual setting for what does not fit, and say what is wrong with a form", () => {
    expect(cleanParams(ending, { days: ["30", "31", "x"], kinds: "AMC", time: "25:00" })).toEqual({ days: ["30"], kinds: ["AMC", "CMC", "OM"], time: "09:00" });
    expect(cleanParams(ending, null)).toEqual(ending.defaults);
    expect(Object.keys(paramErrors(ending, { days: [], kinds: ["AMC"], time: "9" }))).toEqual(["days", "time"]);
  });

  it("say their settings in words", () => {
    expect(ending.says({ days: ["7", "30"], kinds: ["AMC"], time: "10:30" })).toBe("AMC contracts, 30 days and 7 days before, in one list at 10:30".replace("30 days and 7 days", "30 and 7 days"));
    expect(ended.says({ kinds: ["AMC", "CMC", "OM", "WARRANTY", "OTHER"], within: "365", weekday: "5", time: "09:00" })).toBe("All contracts, one list every Friday at 09:00 until each is renewed or cancelled");
  });
});

describe("when a list goes out", () => {
  // Monday to Friday, 9 to 18, in India; 1 January is a holiday. 28 December 2026 is a Monday.
  const cal = { timeZone: "Asia/Kolkata", is24x7: false, days: [0, 1, 2, 3, 4, 5, 6].map((weekday) => ({ weekday, isWorkingDay: weekday > 0 && weekday < 6, startMinute: 540, endMinute: 1080 })), holidays: [{ date: "2027-01-01", recurring: false }] } as BusinessCalendar;
  const at = (t: string) => new Date(`${t}+05:30`);

  it("at its time of day, in the desk's own time zone", () => {
    const p = { time: "09:00" };
    expect(lastSlot(at("2026-12-28T09:00:00"), p, cal)).toEqual(at("2026-12-28T09:00:00"));
    expect(lastSlot(at("2026-12-28T08:59:00"), p, cal)).toEqual(at("2026-12-27T09:00:00"));
    expect(nextSlot(at("2026-12-28T09:00:00"), p, cal)).toEqual(at("2026-12-29T09:00:00"));
  });

  it("only on its weekday, or only on working days", () => {
    expect(nextSlot(at("2026-12-28T10:00:00"), { time: "09:00", weekday: "1" }, cal)).toEqual(at("2027-01-04T09:00:00"));
    expect(nextSlot(at("2026-12-28T10:00:00"), { time: "09:00", weekday: "0" }, cal)).toEqual(at("2027-01-03T09:00:00"));
    expect(nextSlot(at("2027-01-01T10:00:00"), { ...summary.defaults }, cal)).toEqual(at("2027-01-04T09:00:00"));
    expect(nextSlot(at("2027-01-01T10:00:00"), { on: "all", time: "09:00" }, cal)).toEqual(at("2027-01-02T09:00:00"));
  });

  it("once: not again after it looked, and not for a time that was over when it was switched on", () => {
    const p = { time: "09:00" };
    const now = at("2026-12-28T09:03:00");
    expect(isDue(now, p, cal, at("2026-12-28T08:30:00"))).toBe(true);
    expect(isDue(now, p, cal, at("2026-12-28T09:01:00"))).toBe(false);
    expect(isDue(now, p, cal, null)).toBe(false);
    // A server that was off at nine sends it when it is back.
    expect(isDue(at("2026-12-28T15:00:00"), p, cal, at("2026-12-27T09:00:00"))).toBe(true);
  });
});
