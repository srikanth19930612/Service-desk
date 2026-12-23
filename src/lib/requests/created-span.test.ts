import { describe, expect, it } from "vitest";
import { DateTime } from "luxon";
import { appTimeZone } from "@/lib/time";
import { appToday, CREATED_FROM_DAY, createdBoxes, createdFromBoxes, createdSpan, createdWords, daysValue, isDay, shiftDay } from "./created-span";

const TODAY = "2026-12-23";

describe("created days (Phase 405)", () => {
  it("knows a real day from anything else", () => {
    expect(isDay("2026-12-23")).toBe(true);
    expect(isDay("2026-02-30")).toBe(false);
    expect(isDay("23/12/2026")).toBe(false);
    expect(isDay("")).toBe(false);
    expect(isDay(undefined)).toBe(false);
    expect(isDay(["2026-12-23"])).toBe(false);
  });

  it("moves a day across months and years", () => {
    expect(shiftDay("2026-12-31", 1)).toBe("2027-01-01");
    expect(shiftDay("2026-03-01", -1)).toBe("2026-02-28");
    expect(shiftDay("2026-12-23", 0)).toBe("2026-12-23");
  });

  it("writes a day, a span, or nothing when the days are the wrong way round", () => {
    expect(daysValue("2026-12-01", "2026-12-01")).toBe("2026-12-01");
    expect(daysValue("2026-12-01", "2026-12-05")).toBe("2026-12-01..2026-12-05");
    expect(daysValue("2026-12-05", "2026-12-01")).toBe("");
  });

  it("says today in the desk's time zone", () => {
    const at = new Date("2026-12-23T20:30:00Z");
    expect(appToday(at)).toBe(DateTime.fromJSDate(at, { zone: appTimeZone() }).toISODate());
  });
});

describe("createdSpan: the two boxes as the list's one value", () => {
  it("is empty when neither box holds a day", () => {
    expect(createdSpan("", "", TODAY)).toBe("");
    expect(createdSpan("soon", "2026-13-40", TODAY)).toBe("");
  });

  it("takes both days, swapping them when they are the wrong way round", () => {
    expect(createdSpan("2026-12-01", "2026-12-05", TODAY)).toBe("2026-12-01..2026-12-05");
    expect(createdSpan("2026-12-05", "2026-12-01", TODAY)).toBe("2026-12-01..2026-12-05");
    expect(createdSpan("2026-12-05", "2026-12-05", TODAY)).toBe("2026-12-05");
  });

  it("closes a side left open: up to today, or from the first day counted", () => {
    expect(createdSpan("2026-12-01", "", TODAY)).toBe(`2026-12-01..${TODAY}`);
    expect(createdSpan(TODAY, "", TODAY)).toBe(TODAY);
    expect(createdSpan("", "2026-12-05", TODAY)).toBe(`${CREATED_FROM_DAY}..2026-12-05`);
    // A From in the future is that day alone: no request is older than its own start.
    expect(createdSpan("2027-01-10", "", TODAY)).toBe("2027-01-10");
    expect(createdSpan("", "1999-06-01", TODAY)).toBe("1999-06-01");
  });

  it("always writes a day, or a span with both ends in order (the only forms the list's address keeps)", () => {
    // The list's own parser is checked against these in phase405.int.test.ts.
    const kept = (v: string) => {
      const [a, b, ...rest] = v.split("..");
      return !rest.length && isDay(a) && (b === undefined || (isDay(b) && b > a));
    };
    for (const [from, to] of [
      ["2026-12-01", "2026-12-05"],
      ["2026-12-05", "2026-12-01"],
      ["2026-12-01", ""],
      ["", "2026-12-05"],
      ["2027-01-10", ""],
      ["", "1999-06-01"],
    ]) {
      expect(kept(createdSpan(from, to, TODAY)), `${from} / ${to}`).toBe(true);
    }
  });
});

describe("createdBoxes: what the boxes show for a stored value", () => {
  it("shows a day in both boxes and a span in each", () => {
    expect(createdBoxes("2026-12-05")).toEqual({ from: "2026-12-05", to: "2026-12-05" });
    expect(createdBoxes("2026-12-01..2026-12-05")).toEqual({ from: "2026-12-01", to: "2026-12-05" });
  });

  it("leaves From empty for a span that was open at its start", () => {
    expect(createdBoxes(`${CREATED_FROM_DAY}..2026-12-05`)).toEqual({ from: "", to: "2026-12-05" });
    // The first day itself, alone, is a day like any other.
    expect(createdBoxes(CREATED_FROM_DAY)).toEqual({ from: CREATED_FROM_DAY, to: CREATED_FROM_DAY });
  });

  it("shows nothing for no value, or for a value that is not days", () => {
    expect(createdBoxes("")).toBeNull();
    expect(createdBoxes("last_24_hours")).toBeNull();
    expect(createdBoxes("2026-12-05..2026-12-01")).toBeNull();
    expect(createdBoxes("2026-12-01..2026-12-05..2026-12-09")).toBeNull();
  });

  it("gives back the value it was read from", () => {
    for (const value of ["2026-12-05", "2026-12-01..2026-12-05", `${CREATED_FROM_DAY}..2026-12-05`]) {
      const boxes = createdBoxes(value)!;
      expect(createdSpan(boxes.from, boxes.to, TODAY), value).toBe(value);
    }
  });
});

describe("createdFromBoxes: the value after the panel was sent", () => {
  it("takes the days in the boxes over the value before", () => {
    expect(createdFromBoxes("2026-11-01", "2026-12-01", "2026-12-05", TODAY)).toBe("2026-12-01..2026-12-05");
    expect(createdFromBoxes("", "2026-12-01", "", TODAY)).toBe(`2026-12-01..${TODAY}`);
  });

  it("clears days when both boxes were emptied", () => {
    expect(createdFromBoxes("2026-12-01..2026-12-05", "", "", TODAY)).toBe("");
    expect(createdFromBoxes("", "", "", TODAY)).toBe("");
  });

  it("keeps a value the boxes never showed", () => {
    expect(createdFromBoxes("last_24_hours", "", "", TODAY)).toBe("last_24_hours");
    expect(createdFromBoxes("last_24_hours", undefined, undefined, TODAY)).toBe("last_24_hours");
  });

  it("reads a box sent twice, or not as text, as empty", () => {
    expect(createdFromBoxes("", ["2026-12-01", "2026-12-02"], "2026-12-05", TODAY)).toBe(`${CREATED_FROM_DAY}..2026-12-05`);
  });
});

describe("createdWords: the value as a filter says it", () => {
  it("names a day, a span, and a span open at its start", () => {
    expect(createdWords("2026-12-05")).toBe("on 5 Dec 2026");
    expect(createdWords("2026-12-01..2026-12-05")).toBe("from 1 Dec 2026 to 5 Dec 2026");
    expect(createdWords(`${CREATED_FROM_DAY}..2026-12-05`)).toBe("up to 5 Dec 2026");
  });
});
