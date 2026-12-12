// Phase 370: the wall screen's address and refresh choices (pure, shared by the page and the tests).
import { DASHBOARDS, type DashboardKey } from "@/lib/dashboard-layout";

/** How often the wall screen reloads its numbers, in seconds (0: never). */
export const REFRESH_CHOICES = [
  { seconds: 0, label: "Off" },
  { seconds: 30, label: "Every 30 seconds" },
  { seconds: 60, label: "Every minute" },
  { seconds: 120, label: "Every 2 minutes" },
  { seconds: 300, label: "Every 5 minutes" },
  { seconds: 600, label: "Every 10 minutes" },
  { seconds: 900, label: "Every 15 minutes" },
  { seconds: 1800, label: "Every 30 minutes" },
] as const;
export const DEFAULT_REFRESH = 300;

/** The refresh asked for in the address, or the default when absent or not one of the choices. */
export function parseRefresh(raw: unknown): number {
  const n = typeof raw === "string" && /^\d{1,4}$/.test(raw) ? Number(raw) : NaN;
  return REFRESH_CHOICES.some((c) => c.seconds === n) ? n : DEFAULT_REFRESH;
}

/**
 * Phase 383: the wall screen is dark by default, as a TV in a room reads best; "own" follows the
 * person's own theme instead. Kept in the address, like the refresh.
 */
export type WallTheme = "dark" | "own";
export const parseWallTheme = (raw: unknown): WallTheme => (raw === "own" ? "own" : "dark");

const ID = /^[A-Za-z0-9_-]{1,40}$/;

/** The wall screen of a dashboard with its site and group (the group only where the dashboard has one). */
export function wallHref(dashboard: DashboardKey | `d:${string}`, opts: { site?: string; group?: string; refresh?: number; theme?: WallTheme } = {}): string {
  // Phase 374: a custom dashboard ("d:<id>") has both filters.
  const hasGroup = dashboard.startsWith("d:") || DASHBOARDS[dashboard as DashboardKey].group;
  const q = new URLSearchParams({
    ...(dashboard === "helpdesk" ? {} : { dashboard }),
    ...(opts.site && ID.test(opts.site) ? { site: opts.site } : {}),
    ...(opts.group && hasGroup && ID.test(opts.group) ? { group: opts.group } : {}),
    ...(opts.refresh !== undefined && opts.refresh !== DEFAULT_REFRESH ? { refresh: String(opts.refresh) } : {}),
    ...(opts.theme === "own" ? { theme: "own" } : {}),
  }).toString();
  return q ? `/wall?${q}` : "/wall";
}
