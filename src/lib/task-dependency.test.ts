// Phase 183: why a task cannot be closed while a task it waits on is open (the message).
import { describe, expect, it } from "vitest";
import { dependencyMessage } from "./tasks/dependency";

describe("the task dependency message", () => {
  it("names the open tasks the task waits on, three at most", () => {
    expect(dependencyMessage(["Order racks"])).toBe('This task waits on "Order racks", which is still open. Close it first, or remove it from the task\'s dependencies.');
    expect(dependencyMessage(["Order racks", "Order cables"])).toBe('This task waits on "Order racks" and "Order cables", which are still open. Close them first, or remove them from the task\'s dependencies.');
    expect(dependencyMessage(["A", "B", "C"])).toBe('This task waits on "A", "B" and "C", which are still open. Close them first, or remove them from the task\'s dependencies.');
    expect(dependencyMessage(["A", "B", "C", "D", "E"])).toBe('This task waits on "A", "B", "C" and 2 more, which are still open. Close them first, or remove them from the task\'s dependencies.');
  });
});
