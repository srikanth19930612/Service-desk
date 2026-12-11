// Phase 374: the widgets of a custom dashboard, stored as a list of instances. Pure: the pages,
// the actions and the tests share it.
//
// An instance has its own id, so later kinds (a URL, a text, a group of widgets, a saved report)
// can appear more than once. A "widget" instance shows one of the built-in widgets of any
// dashboard; it counts as that dashboard's widget does, with the viewer's own scope.
import { DASHBOARD_KEYS, DASHBOARDS, type DashboardKey, type LayoutItem, type WidgetKey, type WidgetSize } from "@/lib/dashboard-layout";

export type WidgetInstance = { id: string; kind: "widget"; key: WidgetKey; size: WidgetSize };

/** At most this many widgets on one custom dashboard. */
export const MAX_WIDGETS = 40;
/** A custom dashboard's name, at most this long. */
export const MAX_NAME = 80;

const INSTANCE_ID = /^w[a-z0-9]{6,24}$/;

/** The built-in dashboard each widget key belongs to (every key belongs to one only). */
export const OWNER_OF: ReadonlyMap<string, DashboardKey> = new Map(DASHBOARD_KEYS.flatMap((d) => DASHBOARDS[d].widgets.map((w) => [w.key, d] as const)));

/** A widget's name and description, wherever it belongs. */
export function widgetDef(key: string) {
  const owner = OWNER_OF.get(key);
  return owner ? DASHBOARDS[owner].widgets.find((w) => w.key === key) : undefined;
}

/** A fresh instance id. */
export function newInstanceId(): string {
  return `w${crypto.randomUUID().replace(/-/g, "").slice(0, 12)}`;
}

/**
 * The instances kept from a stored or posted list: known kinds and widget keys only, each id once
 * (a missing or malformed id gets a new one), at most MAX_WIDGETS. Anything else is dropped.
 */
export function parseInstances(json: unknown): WidgetInstance[] {
  if (!Array.isArray(json)) return [];
  const seen = new Set<string>();
  const out: WidgetInstance[] = [];
  for (const raw of json) {
    if (out.length >= MAX_WIDGETS) break;
    if (!raw || typeof raw !== "object") continue;
    const item = raw as Record<string, unknown>;
    if ((item.kind ?? "widget") !== "widget") continue;
    const key = typeof item.key === "string" ? item.key : "";
    if (!OWNER_OF.has(key)) continue;
    let id = typeof item.id === "string" && INSTANCE_ID.test(item.id) ? item.id : newInstanceId();
    while (seen.has(id)) id = newInstanceId();
    seen.add(id);
    out.push({ id, kind: "widget", key: key as WidgetKey, size: item.size === "full" ? "full" : "half" });
  }
  return out;
}

/** A built-in dashboard's layout as instances (copying it to a custom dashboard). */
export function instancesFromLayout(layout: LayoutItem[]): WidgetInstance[] {
  return parseInstances(layout.map((l) => ({ kind: "widget", key: l.key, size: l.size })));
}

// ---------------------------------------------------------------- Addresses

const CUSTOM = /^d:([a-z0-9]{20,32})$/;

/** The `dashboard` address value of a custom dashboard. */
export const customKey = (id: string): `d:${string}` => `d:${id}`;

/** The id of the custom dashboard an address names, or null for anything else. */
export function customIdOf(raw: unknown): string | null {
  const m = typeof raw === "string" ? CUSTOM.exec(raw) : null;
  return m ? m[1] : null;
}
