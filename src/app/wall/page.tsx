// Phase 370: the wall screen. A dashboard without the console's menus and header, for a team's TV:
// the dashboard's name and filter, the time it was last read, and its widgets, refreshed on the
// interval chosen (in the address). Counts are the signed-in person's, as on Home; each refresh
// reads them again within their scope. A session that has ended sends the screen to sign in and
// back here afterwards.
import type { Metadata } from "next";
import { DateTime } from "luxon";
import Link from "next/link";
import { redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/auth/session";
import { layoutFor } from "@/lib/dashboard-defaults";
import { DASHBOARD_KEYS, DASHBOARDS, isDashboardKey, type DashboardKey } from "@/lib/dashboard-layout";
import { db } from "@/lib/db";
import { appTimeZone } from "@/lib/time";
import { parseRefresh, wallHref } from "@/lib/wall";
import { dashboardScopes, widgetNodes } from "../(console)/dashboard-nodes";
import { WallControls } from "./wall-controls";

export const metadata: Metadata = { title: "Wall screen" };

const ID = /^[A-Za-z0-9_-]{1,40}$/;

export default async function WallPage({ searchParams }: PageProps<"/wall">) {
  const sp = await searchParams;
  const refresh = parseRefresh(sp.refresh);
  const asked: DashboardKey = isDashboardKey(sp.dashboard) ? sp.dashboard : "helpdesk";
  const siteId = typeof sp.site === "string" && (ID.test(sp.site) || sp.site === "none") ? sp.site : "";
  const user = await getCurrentUser();
  // Signed out (the session ended while the screen ran): sign in, then back to this very screen.
  if (!user) redirect(`/login?next=${encodeURIComponent(wallHref(asked, { site: siteId, group: typeof sp.group === "string" ? sp.group : "", refresh }))}`);
  if (user.userType !== "TECHNICIAN") redirect("/portal");

  const scopes = dashboardScopes(user);
  const available = DASHBOARD_KEYS.filter((k) => scopes[DASHBOARDS[k].module]);
  if (!available.length) redirect("/");
  const dashboard = available.includes(asked) ? asked : available[0];
  const def = DASHBOARDS[dashboard];
  // Phase 373: the Software dashboard has no site filter.
  const siteF = def.site ? siteId : "";
  const groupId = def.group && typeof sp.group === "string" && (ID.test(sp.group) || sp.group === "none") ? sp.group : "";
  const [row, site, group] = await Promise.all([
    db.user.findUnique({ where: { id: user.id }, select: { dashboardLayout: true } }),
    siteF && siteF !== "none" ? db.site.findUnique({ where: { id: siteF }, select: { name: true } }) : null,
    groupId && groupId !== "none" ? db.technicianGroup.findUnique({ where: { id: groupId }, select: { name: true } }) : null,
  ]);
  const [{ layout }, nodeOf] = await Promise.all([layoutFor(user, row?.dashboardLayout, dashboard), widgetNodes(user, dashboard, { siteId: siteF, groupId })]);
  const now = DateTime.now().setZone(appTimeZone());
  const filter = [siteF === "none" ? "No site" : site?.name, groupId === "none" ? "No group" : group?.name].filter(Boolean).join(" · ") || "All sites";
  const home = `/${new URLSearchParams({ ...(dashboard === "helpdesk" ? {} : { dashboard }), ...(siteId ? { site: siteId } : {}), ...(groupId ? { group: groupId } : {}) }).toString().replace(/^(?=.)/, "?")}`;

  return (
    <main className="min-h-screen bg-sd-canvas">
      <header className="flex flex-wrap items-center gap-x-6 gap-y-3 bg-slate-900 px-6 py-4">
        <div className="min-w-0 flex-1">
          <h1 className="text-2xl font-extrabold tracking-[-0.02em] text-white">{def.label} dashboard</h1>
          <p className="text-sm text-white/75">{filter}</p>
        </div>
        <WallControls refresh={refresh} updatedAt={now.toISO()!} updatedLabel={now.toLocaleString(DateTime.TIME_WITH_SECONDS)} />
        <Link href={home} className="text-sm font-medium text-white/85 underline-offset-2 hover:underline">
          Leave the wall screen
        </Link>
      </header>
      <div className="grid gap-4 p-6 lg:grid-cols-2">
        {layout.map((w) => (
          <div key={w.key} className={w.size === "full" ? "lg:col-span-2" : undefined}>
            {nodeOf(w.key)}
          </div>
        ))}
      </div>
    </main>
  );
}
