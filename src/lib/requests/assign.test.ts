import { describe, expect, it } from "vitest";
import { leastLoaded, nextRoundRobin } from "./assign";

describe("nextRoundRobin", () => {
  it("starts with the first member and cycles", () => {
    expect(nextRoundRobin(["c", "a", "b"], null)).toBe("a");
    expect(nextRoundRobin(["c", "a", "b"], "a")).toBe("b");
    expect(nextRoundRobin(["c", "a", "b"], "c")).toBe("a");
  });

  it("copes with the last assignee having left the group", () => {
    expect(nextRoundRobin(["a", "c"], "b")).toBe("c");
  });

  it("returns null for an empty group", () => {
    expect(nextRoundRobin([], "a")).toBeNull();
  });
});

describe("leastLoaded", () => {
  it("picks the member with the fewest open requests", () => {
    expect(leastLoaded(["a", "b", "c"], new Map([["a", 3], ["b", 1], ["c", 2]]))).toBe("b");
  });

  it("treats members with no requests as zero and breaks ties by id", () => {
    expect(leastLoaded(["b", "a"], new Map())).toBe("a");
  });
});
