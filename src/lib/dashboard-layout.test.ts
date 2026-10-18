import { describe, expect, it } from "vitest";
import { DEFAULT_LAYOUT, layoutFromForm, parseLayout } from "./dashboard-layout";

describe("dashboard layout", () => {
  it("keeps known widgets once and falls back to the standard layout", () => {
    expect(parseLayout(null)).toEqual(DEFAULT_LAYOUT);
    expect(parseLayout([{ key: "nope" }])).toEqual(DEFAULT_LAYOUT);
    expect(parseLayout([{ key: "overdue", size: "full" }, { key: "overdue" }, { key: "by-mode", size: "huge" }])).toEqual([
      { key: "overdue", size: "full" },
      { key: "by-mode", size: "half" },
    ]);
  });

  it("reads the customise form in the chosen order", () => {
    const form: Record<string, string> = { show_overdue: "on", order_overdue: "2", show_tiles: "on", order_tiles: "1", size_tiles: "full", show_received: "on", order_received: "x" };
    expect(layoutFromForm((n) => form[n] ?? null)).toEqual([
      { key: "tiles", size: "full" },
      { key: "overdue", size: "half" },
      { key: "received", size: "half" },
    ]);
    expect(layoutFromForm(() => null)).toEqual([]);
  });
});
