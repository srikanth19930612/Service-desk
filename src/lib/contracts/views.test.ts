import { describe, expect, it } from "vitest";
import { CONTRACT_STATE_LABEL, contractState } from "./service";
import { CONTRACT_VIEWS, contractViewOf } from "./views";

describe("contract views", () => {
  it("lists the reference's views, All Contracts first and by default, and keeps the old names", () => {
    expect(Object.values(CONTRACT_VIEWS)).toHaveLength(10);
    expect([contractViewOf(undefined), contractViewOf("nonsense"), contractViewOf("trash")]).toEqual(["all", "all", "trash"]);
    expect([contractViewOf("current"), contractViewOf("ending"), contractViewOf("ended"), contractViewOf("draft")]).toEqual(["open", "expiring_30", "expired", "draft"]);
  });
});

describe("contract states", () => {
  const now = new Date("2026-11-04T10:00:00Z");
  type Contract = Parameters<typeof contractState>[0];
  const base: Contract = { isDraft: false, startDate: new Date("2026-01-01"), endDate: null, notifyDaysBefore: 30, canceledAt: null };

  it("names them as the reference does, a draft before anything else", () => {
    const state = (over: Partial<Contract>) => CONTRACT_STATE_LABEL[contractState({ ...base, ...over }, now)].label;
    expect(state({})).toBe("Active");
    expect(state({ isDraft: true, startDate: new Date("2066-10-17") })).toBe("Draft");
    expect(state({ startDate: new Date("2076-10-16") })).toBe("Yet to be Active");
    expect(state({ startDate: new Date("2026-06-19"), endDate: new Date("2026-10-14") })).toBe("Expired");
    // The end date is a whole day: still running on it.
    expect(state({ endDate: new Date("2026-11-04") })).toBe("Ending soon");
    expect(state({ isDraft: true, canceledAt: now })).toBe("Draft");
  });
});
