// Phase 369: arranging a standard layout in Setup, with the same arranger as on the dashboard page. The widgets
// show the administrator's own data as a preview; each person sees theirs.
import { notFound } from "next/navigation";
import { PageHeader } from "@/components/ui";
import { requireAdmin } from "@/lib/auth/session";
import { audienceName, DASHBOARDS_ADMIN_AREA, parseTarget, startingLayout } from "@/lib/dashboard-defaults";
import { DASHBOARDS, isDashboardKey, sizesFor, type DashboardKey } from "@/lib/dashboard-layout";
import { DashboardArranger } from "../../../dashboard-arranger";
import { widgetNodes } from "../../../dashboard-nodes";
import { saveDefaultAction } from "../actions";

export default async function EditDashboardDefaultPage({ searchParams }: PageProps<"/admin/dashboards/edit">) {
  const admin = await requireAdmin(DASHBOARDS_ADMIN_AREA);
  const sp = await searchParams;
  const dashboard: DashboardKey = isDashboardKey(sp.dashboard) ? sp.dashboard : "helpdesk";
  const audience = parseTarget(sp.target);
  const name = audience ? await audienceName(audience) : null;
  if (!audience || !name) notFound();
  const def = DASHBOARDS[dashboard];
  const [layout, nodeOf] = await Promise.all([startingLayout(dashboard, audience), widgetNodes(admin, dashboard, { siteId: "", groupId: "" })]);
  const labelOf = new Map<string, string>(def.widgets.map((w) => [w.key, w.label]));
  const who = audience.kind === "everyone" ? "everyone" : audience.kind === "role" ? `the ${name} role` : `the ${name} group`;
  const back = `/admin/dashboards?dashboard=${dashboard}`;
  return (
    <div className="space-y-4">
      <PageHeader back={{ href: back, label: "Dashboards" }} title={`${def.label} dashboard for ${who}`} description="The widgets show your own data here; each person sees what they may see." />
      {sp.error === "empty" ? (
        <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-800">
          Keep at least one widget on the dashboard.
        </p>
      ) : null}
      <DashboardArranger
        title={`Arrange the standard ${def.label} dashboard`}
        layout={layout.map((w) => ({ key: w.key, label: labelOf.get(w.key) ?? w.key, size: w.size, sizes: sizesFor(w.key) }))}
        widgets={def.widgets.map((w) => ({ key: w.key, label: w.label, size: w.size, sizes: sizesFor(w.key) }))}
        nodes={Object.fromEntries(def.widgets.map((w) => [w.key, nodeOf(w.key)]))}
        action={saveDefaultAction}
        hidden={{ dashboard, target: sp.target as string }}
        cancelHref={back}
      />
    </div>
  );
}
