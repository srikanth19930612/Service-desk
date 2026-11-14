// Phase 177: the task dependency diagram's layout.
import { describe, expect, it } from "vitest";
import { dependencyGraph, nodeBox } from "./projects/dependency-graph";

const project = { title: "Office move", done: false };
const t = (id: string, milestoneId: string | null = null) => ({ id, title: id, milestoneId, done: false });

describe("the task dependency diagram", () => {
  it("puts the project first, its milestones next, and their tasks after them", () => {
    const g = dependencyGraph(project, [{ id: "m1", title: "Pack", done: false }], [t("a", "m1"), t("b")], []);
    const at = Object.fromEntries(g.nodes.map((n) => [n.id, n.col]));
    expect(at).toEqual({ project: 0, m1: 1, a: 2, b: 1 });
    expect(g.edges).toEqual([
      { from: "project", to: "m1", kind: "member" },
      { from: "m1", to: "a", kind: "member" },
      { from: "project", to: "b", kind: "member" },
    ]);
  });

  it("chains a task after the tasks it waits on, with an arrow for each and no dashed line", () => {
    const g = dependencyGraph(project, [{ id: "m1", title: "Move", done: false }], [t("legacy", "m1"), t("core", "m1"), t("iwan", "m1"), t("check", "m1")], [
      { taskId: "core", dependsOnId: "legacy" },
      { taskId: "iwan", dependsOnId: "core" },
      { taskId: "check", dependsOnId: "legacy" },
      { taskId: "check", dependsOnId: "iwan" },
    ]);
    const col = Object.fromEntries(g.nodes.map((n) => [n.id, n.col]));
    expect(col).toMatchObject({ legacy: 2, core: 3, iwan: 4, check: 5 });
    expect(g.edges.filter((e) => e.kind === "member").map((e) => e.to)).toEqual(["m1", "legacy"]);
    expect(g.edges.filter((e) => e.kind === "dependsOn").map((e) => `${e.from}>${e.to}`)).toEqual(["legacy>core", "core>iwan", "legacy>check", "iwan>check"]);
    // A chain reads along one row: Check sits after IWAN, the later of the two it waits on.
    const row = Object.fromEntries(g.nodes.map((n) => [n.id, n.row]));
    expect(new Set([row.legacy, row.core, row.iwan, row.check]).size).toBe(1);
    expect(g.cols).toBe(6);
  });

  it("gives every leaf its own row and centres a parent on its children", () => {
    const g = dependencyGraph(project, [{ id: "m1", title: "M", done: false }], [t("a", "m1"), t("b", "m1"), t("c", "m1")], []);
    const row = Object.fromEntries(g.nodes.map((n) => [n.id, n.row]));
    expect([row.a, row.b, row.c]).toEqual([0, 1, 2]);
    expect(row.m1).toBe(1);
    expect(row.project).toBe(1);
    expect(g.rows).toBe(3);
  });

  it("leaves out links to tasks not shown, links to itself, and cuts a loop", () => {
    const g = dependencyGraph(project, [], [t("a"), t("b")], [
      { taskId: "a", dependsOnId: "hidden" },
      { taskId: "a", dependsOnId: "a" },
      { taskId: "a", dependsOnId: "b" },
      { taskId: "b", dependsOnId: "a" },
    ]);
    expect(g.nodes).toHaveLength(3);
    expect(g.nodes.every((n) => Number.isFinite(n.col) && Number.isFinite(n.row))).toBe(true);
    expect(g.edges.some((e) => e.from === "hidden" || (e.from === "a" && e.to === "a"))).toBe(false);
  });

  it("draws an empty project as the project alone", () => {
    const g = dependencyGraph(project, [], [], []);
    expect(g.nodes).toEqual([{ id: "project", kind: "project", label: "Office move", done: false, col: 0, row: 0 }]);
    expect(g.edges).toEqual([]);
    expect(g.rows).toBe(1);
  });

  it("lays boxes across the page, or down it", () => {
    const size = { w: 200, h: 36, gapX: 64, gapY: 14, pad: 16 };
    expect(nodeBox({ col: 2, row: 1 }, false, size)).toEqual({ x: 16 + 2 * 264, y: 16 + 50, w: 200, h: 36 });
    expect(nodeBox({ col: 2, row: 1 }, true, size)).toEqual({ x: 16 + 214, y: 16 + 2 * 100, w: 200, h: 36 });
  });
});
