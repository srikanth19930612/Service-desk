// Phase 250: the number the next request gets.
import { describe, expect, it } from "vitest";
import { lowestNext, MAX_REQUEST_NUMBER, nextFromSequence, nextNumberError } from "./request-numbering";

describe("the next request number", () => {
  it("reads the sequence's next value", () => {
    expect(nextFromSequence(BigInt(41), true)).toBe(42);
    // Set but not yet used (setval with is_called false): that value comes next.
    expect(nextFromSequence(100, false)).toBe(100);
  });

  it("only moves forward: past every used number and not behind the sequence", () => {
    expect(lowestNext(42, 30)).toBe(42);
    expect(lowestNext(42, 60)).toBe(61);
    expect(nextNumberError("1000", 42, 30)).toBeNull();
    expect(nextNumberError("42", 42, 30)).toBeNull();
    expect(nextNumberError("41", 42, 30)).toBe("Choose 42 or higher: numbers only move forward, so none is used twice.");
    expect(nextNumberError("60", 42, 60)).toBe("Choose 61 or higher: numbers only move forward, so none is used twice.");
  });

  it("takes whole numbers within the column's range", () => {
    expect(nextNumberError("", 1, 0)).toBe("Enter a whole number.");
    expect(nextNumberError("12.5", 1, 0)).toBe("Enter a whole number.");
    expect(nextNumberError("-3", 1, 0)).toBe("Enter a whole number.");
    expect(nextNumberError(" 7 ", 1, 0)).toBeNull();
    expect(nextNumberError(String(MAX_REQUEST_NUMBER + 1), 1, 0)).toBe(`Choose a number up to ${MAX_REQUEST_NUMBER}.`);
  });
});
