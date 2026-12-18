// Phase 374: the widgets of a custom dashboard, stored as a list of instances. Pure: the pages,
// the actions and the tests share it.
//
// An instance has its own id, so any kind can appear more than once. A "widget" instance shows one
// of the built-in widgets of any dashboard; it counts as that dashboard's widget does, with the
// viewer's own scope. Phase 375 adds links ("url"), notes ("text") and groups of built-in widgets.
// Phase 380: saved reports ("report"), shown to each viewer only if they may open the report.
import { DASHBOARD_KEYS, DASHBOARDS, fitSize, sizesFor, type DashboardKey, type LayoutItem, type WidgetKey, type WidgetSize } from "@/lib/dashboard-layout";
import { chartOf, type ChartKind } from "./look";

/** A built-in widget of any dashboard; Phase 378: with the chart chosen for it, where it offers one. */
export type WidgetInstance = { id: string; kind: "widget"; key: WidgetKey; size: WidgetSize; chart?: ChartKind };
/** Phase 375: a link to a web page, opened in a new tab. */
export type UrlInstance = { id: string; kind: "url"; title: string; url: string; size: WidgetSize };
/** Phase 375: a note in plain text. */
export type TextInstance = { id: string; kind: "text"; title: string; text: string; size: WidgetSize };
/** Phase 375: several built-in widgets under one title, one shown at a time. */
export type GroupInstance = { id: string; kind: "group"; title: string; children: WidgetInstance[]; size: WidgetSize };
/** Phase 380: a saved report, by its id. */
export type ReportInstance = { id: string; kind: "report"; reportId: string; size: WidgetSize };
export type Instance = WidgetInstance | UrlInstance | TextInstance | GroupInstance | ReportInstance;
export type InstanceKind = Instance["kind"];

/** At most this many widgets on one custom dashboard (a group counts once). */
export const MAX_WIDGETS = 40;
/** At most this many widgets in one group. */
export const MAX_GROUP = 6;
/** A custom dashboard's name, at most this long. */
export const MAX_NAME = 80;
export const MAX_TITLE = 80;
export const MAX_URL = 500;
export const MAX_TEXT = 2000;
/** Phase 380: at most this many saved reports on one dashboard (each is run when it is drawn). */
export const MAX_REPORTS = 6;
/** A saved report's id. */
export const REPORT_ID = /^c[a-z0-9]{20,32}$/;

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

/** One line of text: spaces collapsed, control characters dropped, at most `max` long. */
function line(v: unknown, max: number): string {
  return typeof v === "string" ? v.replace(/[\u0000-\u001f\u007f]/g, " ").replace(/\s+/g, " ").trim().slice(0, max) : "";
}

/**
 * Phase 375: a web address a link widget may hold: http or https only (never javascript: or
 * data:), without a user name or password in it, at most MAX_URL long. Null for anything else.
 */
export function safeUrl(v: unknown): string | null {
  if (typeof v !== "string") return null;
  const raw = v.trim();
  if (!raw || raw.length > MAX_URL) return null;
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return null;
  }
  if ((url.protocol !== "https:" && url.protocol !== "http:") || url.username || url.password || !url.hostname) return null;
  return url.toString();
}

/** The plain text of a text widget: line breaks kept, other control characters dropped, at most MAX_TEXT. */
function plainText(v: unknown): string {
  return typeof v === "string" ? v.replace(/\r\n?/g, "\n").replace(/[\u0000-\u0009\u000b-\u001f\u007f]/g, "").trim().slice(0, MAX_TEXT) : "";
}

/**
 * The instances kept from a stored or posted list: known kinds and widget keys only, each id once
 * across the whole dashboard (a missing or malformed id gets a new one), at most MAX_WIDGETS, and
 * at most MAX_GROUP built-in widgets in a group. A link needs a safe address; a text needs text; a
 * group with no widget left is dropped. Anything else is dropped.
 */
export function parseInstances(json: unknown): Instance[] {
  if (!Array.isArray(json)) return [];
  const seen = new Set<string>();
  const idOf = (v: unknown) => {
    let id = typeof v === "string" && INSTANCE_ID.test(v) ? v : newInstanceId();
    while (seen.has(id)) id = newInstanceId();
    seen.add(id);
    return id;
  };
  const widget = (item: Record<string, unknown>): WidgetInstance | null => {
    const key = typeof item.key === "string" ? item.key : "";
    if (!OWNER_OF.has(key)) return null;
    const chart = chartOf(key, item.chart);
    return { id: idOf(item.id), kind: "widget", key: key as WidgetKey, size: fitSize(key, item.size), ...(chart ? { chart } : {}) };
  };
  const out: Instance[] = [];
  let reports = 0;
  for (const raw of json) {
    if (out.length >= MAX_WIDGETS) break;
    if (!raw || typeof raw !== "object") continue;
    const item = raw as Record<string, unknown>;
    // Phase 390: links, notes and reports take any width; groups take the widths their widgets do.
    const size: WidgetSize = fitSize("", item.size);
    switch (item.kind ?? "widget") {
      case "widget": {
        const w = widget(item);
        if (w) out.push(w);
        break;
      }
      case "url": {
        const url = safeUrl(item.url);
        if (url) out.push({ id: idOf(item.id), kind: "url", title: line(item.title, MAX_TITLE) || new URL(url).hostname, url, size });
        break;
      }
      case "text": {
        const text = plainText(item.text);
        if (text) out.push({ id: idOf(item.id), kind: "text", title: line(item.title, MAX_TITLE) || "Note", text, size });
        break;
      }
      case "group": {
        const children = (Array.isArray(item.children) ? item.children : [])
          .filter((c): c is Record<string, unknown> => Boolean(c) && typeof c === "object" && ((c as Record<string, unknown>).kind ?? "widget") === "widget")
          .map(widget)
          .filter((c): c is WidgetInstance => c !== null)
          .slice(0, MAX_GROUP);
        if (children.length) out.push({ id: idOf(item.id), kind: "group", title: line(item.title, MAX_TITLE) || "Widgets", children, size: groupSize(children, size) });
        break;
      }
      case "report": {
        if (typeof item.reportId === "string" && REPORT_ID.test(item.reportId) && reports < MAX_REPORTS) {
          reports++;
          out.push({ id: idOf(item.id), kind: "report", reportId: item.reportId, size });
        }
        break;
      }
    }
  }
  return out;
}

/** Phase 390: the widths an instance may take (a group: those all its widgets may take). */
export function instanceSizes(i: Instance): readonly WidgetSize[] {
  if (i.kind === "widget") return sizesFor(i.key);
  if (i.kind === "group") return i.children.reduce<readonly WidgetSize[]>((acc, c) => acc.filter((s) => sizesFor(c.key).includes(s)), sizesFor(""));
  return sizesFor("");
}

/** A group's width: as asked, or the narrowest its widgets all allow. */
function groupSize(children: WidgetInstance[], size: WidgetSize): WidgetSize {
  const offered = instanceSizes({ id: "", kind: "group", title: "", children, size });
  return offered.includes(size) ? size : offered[0];
}

/** Every built-in widget a dashboard shows, groups opened up. */
export function builtInWidgets(list: Instance[]): WidgetInstance[] {
  return list.flatMap((i) => (i.kind === "widget" ? [i] : i.kind === "group" ? i.children : []));
}

/** Phase 380: the saved reports a dashboard shows. */
export const reportIdsOf = (list: Instance[]) => list.flatMap((i) => (i.kind === "report" ? [i.reportId] : []));

/** A widget's name in the editor and the arranger: a saved report by its name, where the person may open it. */
export function instanceLabel(i: Instance, reportNames: ReadonlyMap<string, string>): string {
  if (i.kind === "report") return reportNames.get(i.reportId) ?? "Saved report";
  return i.kind === "widget" ? (widgetDef(i.key)?.label ?? i.key) : i.title;
}

/**
 * Phase 391: the widgets of a custom dashboard, by id, for the arranger on Home. The same widget
 * twice (with two charts, say) is told apart by a number, so each handle has a name of its own.
 */
export function arrangeItems(list: Instance[], reportNames: ReadonlyMap<string, string>) {
  const count = new Map<string, number>();
  return list.map((i) => {
    const name = instanceLabel(i, reportNames);
    const n = (count.get(name) ?? 0) + 1;
    count.set(name, n);
    return { key: i.id, label: n > 1 ? `${name} (${n})` : name, size: i.size, sizes: instanceSizes(i) };
  });
}

/**
 * Phase 391: a custom dashboard as arranged on Home. `json` is the order and widths sent, by
 * widget id; `known` the ids the arranger started with. Each widget keeps all it has stored but
 * its place and width (read as the widget allows). One the arranger knew and left out is
 * removed; one added since arranging began stays, at the end. Unknown ids and repeats are
 * dropped. Null when nothing would be left, or for anything that is not such a list.
 */
export function arrangedInstances(stored: unknown, json: string, known: ReadonlySet<string>): Instance[] | null {
  let sent: unknown = null;
  try {
    sent = json.length <= 20_000 ? JSON.parse(json) : null;
  } catch {
    sent = null;
  }
  if (!Array.isArray(sent)) return null;
  const byId = new Map(parseInstances(stored).map((i) => [i.id, i]));
  const placed = new Set<string>();
  const out: Instance[] = [];
  for (const item of sent.slice(0, MAX_WIDGETS)) {
    const key = item && typeof item === "object" ? (item as Record<string, unknown>).key : undefined;
    const found = typeof key === "string" ? byId.get(key) : undefined;
    if (!found || placed.has(found.id)) continue;
    placed.add(found.id);
    out.push({ ...found, size: (item as Record<string, unknown>).size } as Instance);
  }
  if (!out.length) return null;
  for (const i of byId.values()) if (!placed.has(i.id) && !known.has(i.id)) out.push(i);
  return parseInstances(out);
}

/** A built-in dashboard's layout as instances (copying it to a custom dashboard). */
export function instancesFromLayout(layout: LayoutItem[]): Instance[] {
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
