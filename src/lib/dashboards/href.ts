/** Phase 435: where the dashboards live. Home ("/") is the person's own workspace. */
export const DASHBOARD_PATH = "/dashboard";

/** The parameters of a dashboard's address. Before Phase 435 they stood on Home's, so bookmarks with one are sent on. */
export const DASHBOARD_PARAMS = ["dashboard", "site", "group", "period", "start", "end", "compare", "trend", "heat", "priority", "technician", "arrange", "full", "deleted"] as const;

/** Where an address of Home made for a dashboard now goes; null when it asks for Home itself. Pure. */
export function movedDashboard(sp: Record<string, string | string[] | undefined>): string | null {
  const q = new URLSearchParams(DASHBOARD_PARAMS.flatMap((k) => (typeof sp[k] === "string" ? [[k, sp[k]]] : [])));
  return q.size ? `${DASHBOARD_PATH}?${q}` : null;
}
