// Phase 381: the pure parts of Setup > Data retention.
import { describe, expect, it } from "vitest";
import { trashCutoff } from "./projects/trash";
import { counted, daysBefore, notificationPurgeWhere, shortened } from "./retention";
import { SETTINGS } from "./settings";

const DAY = 86_400_000;
const now = new Date("2026-12-11T10:00:00Z");

describe("data retention", () => {
  it("keeps the periods fixed before until someone saves", () => {
    expect(SETTINGS.retention.parse({})).toEqual({ trashDays: 30, notificationReadDays: 90, notificationUnreadDays: 365, systemLogDays: 180 });
  });

  it("refuses periods outside 1 to 3650 whole days in the stored setting", () => {
    for (const bad of [0, 3651, 1.5, -1]) expect(SETTINGS.retention.safeParse({ trashDays: bad }).success).toBe(false);
    expect(SETTINGS.retention.safeParse({ trashDays: 3650 }).success).toBe(true);
  });

  it("counts days back from now", () => {
    expect(daysBefore(now, 30)).toEqual(new Date(now.getTime() - 30 * DAY));
    expect(trashCutoff(now)).toEqual(new Date(now.getTime() - 30 * DAY));
    expect(trashCutoff(now, 7)).toEqual(new Date(now.getTime() - 7 * DAY));
  });

  it("names only the periods made shorter", () => {
    const before = { trashDays: 30, notificationReadDays: 90, notificationUnreadDays: 365, systemLogDays: 90 };
    expect(shortened(before, { ...before, trashDays: 60, systemLogDays: 30 })).toEqual(["systemLogDays"]);
    expect(shortened(before, before)).toEqual([]);
  });

  it("deletes read notifications past their days and any past the longer limit", () => {
    expect(notificationPurgeWhere({ notificationReadDays: 10, notificationUnreadDays: 20 }, now)).toEqual({
      OR: [{ readAt: { not: null }, createdAt: { lt: new Date(now.getTime() - 10 * DAY) } }, { createdAt: { lt: new Date(now.getTime() - 20 * DAY) } }],
    });
  });

  it("words counts in the singular and plural", () => {
    expect(counted(1, "contract", "contracts")).toBe("1 contract");
    expect(counted(3, "contract", "contracts")).toBe("3 contracts");
  });
});
