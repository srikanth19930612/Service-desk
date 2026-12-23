// Phase 408: the solution list's sort choices and the fixed ORDER BY each one stands for.
import { describe, expect, it } from "vitest";
import { sortKeyOf } from "@/lib/list-table";
import { isSolutionSort, SOLUTION_SORTS, solutionOrderSql, type SolutionSortKey } from "./list-sort";

const KEYS = Object.keys(SOLUTION_SORTS) as SolutionSortKey[];

describe("SOLUTION_SORTS", () => {
  it("offers the list's columns, each under its own name", () => {
    expect(KEYS).toEqual(["number", "title", "topic", "status", "author", "views", "helpful", "reviewAt", "createdAt", "updatedAt"]);
    const labels = KEYS.map((k) => SOLUTION_SORTS[k].label);
    expect(new Set(labels).size).toBe(labels.length);
    expect(labels.every((l) => l.trim() === l && l.length > 0)).toBe(true);
  });

  it("is read from the address as the other lists read theirs", () => {
    expect(sortKeyOf(SOLUTION_SORTS, "views")).toBe("views");
    for (const bad of ["", "toString", "constructor", "__proto__", "s.number; DROP TABLE x", ["views"], undefined]) expect(sortKeyOf(SOLUTION_SORTS, bad)).toBeNull();
  });
});

describe("isSolutionSort", () => {
  it("knows the keys and nothing an object inherits", () => {
    for (const k of KEYS) expect(isSolutionSort(k)).toBe(true);
    for (const bad of ["toString", "hasOwnProperty", "__proto__", "Views", " views", "", null, undefined, 3, {}, ["views"]]) expect(isSolutionSort(bad)).toBe(false);
  });
});

describe("solutionOrderSql", () => {
  it("gives every key an order, descending unless ascending is asked for", () => {
    for (const k of KEYS) {
      expect(solutionOrderSql(k, "desc")).toMatch(/ DESC/);
      expect(solutionOrderSql(k, "asc")).toMatch(/ ASC/);
      // Anything that is not "asc" is the default, never text of its own.
      for (const dir of [undefined, null, "", "ASC", "up", "asc; DROP TABLE x", 1]) expect(solutionOrderSql(k, dir)).toBe(solutionOrderSql(k, "desc"));
    }
  });

  it("sorts the number by itself and breaks every other tie by number, newest first", () => {
    expect(solutionOrderSql("number", "asc")).toBe("s.number ASC");
    expect(solutionOrderSql("number", "desc")).toBe("s.number DESC");
    for (const k of KEYS.filter((x) => x !== "number")) {
      expect(solutionOrderSql(k, "asc")).toMatch(/, s\.number DESC$/);
      expect(solutionOrderSql(k, "desc")).toMatch(/, s\.number DESC$/);
    }
  });

  it("puts empty values last, whichever way, for the columns that can be empty", () => {
    for (const k of ["topic", "author", "reviewAt"] as const) {
      expect(solutionOrderSql(k, "asc")).toContain(" ASC NULLS LAST,");
      expect(solutionOrderSql(k, "desc")).toContain(" DESC NULLS LAST,");
    }
    for (const k of KEYS.filter((x) => !["topic", "author", "reviewAt"].includes(x))) expect(solutionOrderSql(k, "asc")).not.toContain("NULLS");
  });

  it("sorts names without regard to case and reads the topic and the author by their name", () => {
    expect(solutionOrderSql("title", "asc")).toBe("lower(s.title) ASC, s.number DESC");
    expect(solutionOrderSql("topic", "asc")).toBe(`(SELECT lower(t.name) FROM "SolutionTopic" t WHERE t.id = s."topicId") ASC NULLS LAST, s.number DESC`);
    expect(solutionOrderSql("author", "desc")).toBe(`(SELECT lower(u.name) FROM "User" u WHERE u.id = s."authorId") DESC NULLS LAST, s.number DESC`);
    expect(solutionOrderSql("helpful", "desc")).toBe(`s."helpfulCount" DESC, s.number DESC`);
  });

  it("has no order for a key the list does not offer, so text from an address never reaches the query", () => {
    for (const bad of ["", "toString", "constructor", "__proto__", "content", "s.number", "number; DROP TABLE x", "number DESC, (SELECT 1)", null, undefined, 0, {}, ["number"]]) {
      expect(solutionOrderSql(bad, "asc")).toBeNull();
    }
  });

  it("is built from fixed text only", () => {
    for (const k of KEYS) for (const dir of ["asc", "desc"]) expect(solutionOrderSql(k, dir)).toMatch(/^[A-Za-z0-9_."() =,]+$/);
  });
});
