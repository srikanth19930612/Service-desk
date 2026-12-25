import { ActionForm, ConfirmButton } from "@/components/action-form";
import Link from "next/link";
import { PageHeader } from "@/components/ui";
import { can, requireUser } from "@/lib/auth/session";
import { DASHBOARDS_ADMIN_AREA, layoutFor, sourceLabel, standardFor } from "@/lib/dashboard-defaults";
import { DASHBOARDS, isDashboardKey, SIZE_LABEL, sizesFor, type DashboardKey } from "@/lib/dashboard-layout";
import { db } from "@/lib/db";
import { arrangeHref } from "../../dashboard-charts";
import { resetDashboardAction, saveDashboardAction } from "./actions";

export default async function CustomiseDashboardPage({ searchParams }: PageProps<"/dashboard/customise">) {
  const user = await requireUser();
  const sp = await searchParams;
  // Phase 367: each dashboard has its own layout (the Helpdesk one without a parameter, as before).
  const dashboard: DashboardKey = isDashboardKey(sp.dashboard) ? sp.dashboard : "helpdesk";
  const def = DASHBOARDS[dashboard];
  const WIDGETS = def.widgets;
  const row = await db.user.findUnique({ where: { id: user.id }, select: { dashboardLayout: true } });
  // Phase 369: the person's own layout, else the standard one set for them; and where it comes from.
  const { layout, source } = await layoutFor(user, row?.dashboardLayout, dashboard);
  const standard = source.kind === "own" ? (await standardFor(user, dashboard)).source : source;
  const position = (key: string) => layout.findIndex((l) => l.key === key);
  // Shown widgets first, in their order, then the others.
  const ordered = [...WIDGETS].sort((a, b) => {
    const pa = position(a.key);
    const pb = position(b.key);
    return (pa < 0 ? 1000 : pa) - (pb < 0 ? 1000 : pb);
  });
  return (
    <div className="space-y-4">
      <PageHeader back={{ href: dashboard === "helpdesk" ? "/dashboard" : `/dashboard?dashboard=${dashboard}`, label: "Dashboards" }}
        title={dashboard === "helpdesk" ? "Customise your dashboard" : `Customise your ${def.label} dashboard`}
        description="Choose the widgets on this dashboard and their width. Only you see this layout; every widget counts only what you may see."
        actions={<ConfirmButton action={resetDashboardAction.bind(null, dashboard)} label="Back to the standard layout" variant="ghost" confirm="Use the standard layout again?" />}
      />
      <p className="text-sm text-sd-text" data-testid="layout-source">
        {source.kind === "own" ? `You see your own layout. "Back to the standard layout" gives you ${sourceLabel(standard)}.` : `You see ${sourceLabel(source)}. Saving here makes it your own.`}
        {can(user, DASHBOARDS_ADMIN_AREA, "manage") ? (
          <>
            {" "}
            <Link href={`/admin/dashboards?dashboard=${dashboard}`} className="font-medium text-indigo-700 hover:underline">
              Set the standard layouts
            </Link>
          </>
        ) : null}
      </p>
      {/* Phase 368: the order is set on the dashboard itself (drag and drop, or the arrow keys). */}
      <p className="text-sm text-sd-muted">
        To change the order, <Link href={arrangeHref(dashboard)} className="font-medium text-indigo-700 hover:underline">arrange the widgets on the dashboard</Link>. A widget shown here for the first time goes at the end.
      </p>
      <ActionForm action={saveDashboardAction} submitLabel="Save dashboard" className="space-y-3">
        <input type="hidden" name="dashboard" value={dashboard} />
        <ul className="divide-y divide-slate-100 rounded-lg border border-slate-200 bg-white">
          {ordered.map((w, i) => {
            const at = position(w.key);
            const current = at >= 0 ? layout[at] : null;
            return (
              <li key={w.key} className="grid gap-2 px-4 py-3 text-sm sm:grid-cols-[1fr_auto] sm:items-center">
                {/* The place it has now; the shown widgets keep their order. */}
                <input type="hidden" name={`order_${w.key}`} value={i + 1} />
                <label className="flex items-start gap-2">
                  <input type="checkbox" name={`show_${w.key}`} defaultChecked={Boolean(current)} className="mt-1" />
                  <span>
                    <span className="font-medium">{w.label}</span>
                    <span className="block text-xs text-slate-500">{w.description}</span>
                  </span>
                </label>
                <label className="flex items-center gap-1 text-xs text-slate-600">
                  Width
                  <select name={`size_${w.key}`} defaultValue={current?.size ?? w.size} aria-label={`Width of ${w.label}`} className="rounded border border-slate-300 bg-white px-2 py-1">
                    {/* Phase 390: four widths, those the widget may take. */}
                    {sizesFor(w.key).map((s) => (
                      <option key={s} value={s}>
                        {SIZE_LABEL[s]}
                      </option>
                    ))}
                  </select>
                </label>
              </li>
            );
          })}
        </ul>
      </ActionForm>
    </div>
  );
}
