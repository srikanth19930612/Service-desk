// Phase 379: whether a person may star or pin a dashboard, and which of their marked dashboards
// they may still see. The same rules as the dashboard switcher: a built-in dashboard needs the
// view right of its module; a custom one must be one they may see (Phase 374).
import type { CurrentUser } from "@/lib/auth/session";
import { DASHBOARDS, isDashboardKey } from "@/lib/dashboard-layout";
import { dashboardFor } from "./custom";
import { customIdOf } from "./instances";
import { dashboardScopes } from "./scopes";

export async function canMarkDashboard(user: CurrentUser, ref: unknown): Promise<boolean> {
  const id = customIdOf(ref);
  if (id) return (await dashboardFor(user, id)) !== null;
  return isDashboardKey(ref) && dashboardScopes(user)[DASHBOARDS[ref].module] !== null;
}
