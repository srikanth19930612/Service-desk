import { describe, expect, it, vi } from "vitest";

vi.mock("@/lib/db", () => ({ db: {} }));

import { withUnderMore } from "./nav-empty";
import { NAV_TABS } from "./nav-tabs";

describe("moving unused modules under More", () => {
  it("adds to what is already there and keeps the saved order", () => {
    const saved = { order: ["/", "/requests", "/reports", "/problems"], more: ["/reports"] };
    expect(withUnderMore(saved, ["/problems", "/cmdb", "/reports"])).toEqual({ order: saved.order, more: ["/reports", "/problems", "/cmdb"] });
  });
  it("starts from the standard order when none was saved, and never folds Home or Requests", () => {
    expect(withUnderMore(null, ["/releases", "/", "/requests"])).toEqual({ order: NAV_TABS.map((t) => t.href), more: ["/releases"] });
  });
});