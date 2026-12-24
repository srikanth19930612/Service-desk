// Phase 425: the menu items of modules that hold no records yet, so Setup can offer to put them
// under More until they are used. Read only; the move is a press of a button in Setup.
import { db } from "@/lib/db";
import { ALWAYS_IN_VIEW, NAV_TABS, type NavLayout } from "./nav-tabs";

/** How many records each record-keeping tab holds (trashed ones count: the module has been used). */
const COUNTS: Record<string, () => Promise<number>> = {
  "/problems": () => db.problem.count(),
  "/changes": () => db.change.count(),
  "/releases": () => db.release.count(),
  "/solutions": () => db.solution.count(),
  "/assets": () => db.asset.count(),
  "/cmdb": () => db.ci.count(),
};

/** Tabs whose module holds no records and that are not under More already. */
export async function emptyTabs(layout: NavLayout | null): Promise<{ href: string; label: string }[]> {
  const candidates = NAV_TABS.filter((t) => COUNTS[t.href] && !ALWAYS_IN_VIEW.includes(t.href) && !layout?.more.includes(t.href));
  const counts = await Promise.all(candidates.map((t) => COUNTS[t.href]()));
  return candidates.filter((_, i) => counts[i] === 0).map((t) => ({ href: t.href, label: t.label }));
}

/** The layout with these tabs under More too; the order stays (the standard order when none was saved). Pure. */
export function withUnderMore(layout: NavLayout | null, hrefs: string[]): NavLayout {
  const order = layout?.order.length ? layout.order : NAV_TABS.map((t) => t.href);
  return { order, more: [...new Set([...(layout?.more ?? []), ...hrefs])].filter((h) => !ALWAYS_IN_VIEW.includes(h)) };
}