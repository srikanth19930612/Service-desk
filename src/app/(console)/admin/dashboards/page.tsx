// Phase 369: Setup > Dashboards. The standard layout of each dashboard for everyone, a role or a
// technician group; who has no layout of their own gets the first that applies to them.
import { ChevronDown, ChevronUp } from "lucide-react";
import Link from "next/link";
import { ConfirmButton } from "@/components/action-form";
import { ButtonLink, Card, cx, PageHeader, Table, Td } from "@/components/ui";
import { requireAdmin } from "@/lib/auth/session";
import { DASHBOARDS_ADMIN_AREA, listDefaults } from "@/lib/dashboard-defaults";
import { DASHBOARD_KEYS, DASHBOARDS, isDashboardKey, type DashboardKey } from "@/lib/dashboard-layout";
import { db } from "@/lib/db";
import { formatDateTime } from "@/lib/time";
import { deleteDefaultAction, moveDefaultAction } from "./actions";

const KIND_LABEL = { group: "Technician group", role: "Role", everyone: "Everyone" } as const;

export default async function DashboardDefaultsPage({ searchParams }: PageProps<"/admin/dashboards">) {
  await requireAdmin(DASHBOARDS_ADMIN_AREA);
  const sp = await searchParams;
  const dashboard: DashboardKey = isDashboardKey(sp.dashboard) ? sp.dashboard : "helpdesk";
  const def = DASHBOARDS[dashboard];
  const [rows, roles, groups] = await Promise.all([
    listDefaults(dashboard),
    db.role.findMany({ orderBy: { name: "asc" }, select: { id: true, name: true } }),
    db.technicianGroup.findMany({ where: { isActive: true }, orderBy: { name: "asc" }, select: { id: true, name: true } }),
  ]);
  const set = new Set(rows.map((r) => r.target));
  const iconButton = "inline-flex h-7 w-7 items-center justify-center rounded-md text-sd-muted hover:bg-sd-canvas hover:text-indigo-700 disabled:opacity-40";
  return (
    <div className="space-y-4">
      <PageHeader
        title="Dashboards"
        description="The standard layout of each dashboard on Home, for everyone, a role or a technician group. People who have not arranged a dashboard themselves get the first that applies to them: their technician group's, else their role's, else everyone's, else the built-in one. They can still arrange or customise it for themselves."
      />
      <nav aria-label="Dashboards" className="flex flex-wrap gap-1">
        {DASHBOARD_KEYS.map((k) => (
          <Link
            key={k}
            href={`/admin/dashboards?dashboard=${k}`}
            aria-current={k === dashboard ? "page" : undefined}
            className={cx("rounded-md px-3 py-1.5 text-sm font-medium", k === dashboard ? "bg-indigo-600 text-white" : "bg-white text-sd-text shadow-card hover:text-indigo-700")}
          >
            {DASHBOARDS[k].label}
          </Link>
        ))}
      </nav>
      {sp.saved === "1" ? (
        <p role="status" className="rounded-lg bg-green-50 px-3 py-2 text-sm text-green-800">
          The standard layout is saved.
        </p>
      ) : null}
      {sp.error === "gone" ? (
        <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-800">
          That role or group no longer exists.
        </p>
      ) : null}
      <Table head={["Applies to", "Widgets", "Last changed", <span key="a" className="sr-only">Actions</span>]} empty={`No standard layout is set for the ${def.label} dashboard: everyone gets the built-in one.`}>
        {rows.map((r) => {
          const ofKind = rows.filter((x) => x.kind === r.kind);
          const at = ofKind.findIndex((x) => x.id === r.id);
          const who = r.kind === "everyone" ? "Everyone" : `${KIND_LABEL[r.kind]}: ${r.name}`;
          return (
            <tr key={r.id}>
              <Td className="font-medium text-sd-title">{who}</Td>
              <Td>{r.widgets}</Td>
              <Td className="text-sd-muted">
                {formatDateTime(r.updatedAt)}
                {r.updatedBy ? ` by ${r.updatedBy.name}` : ""}
              </Td>
              <Td>
                <div className="flex items-center justify-end gap-1">
                  {r.kind !== "everyone" && ofKind.length > 1 ? (
                    <form action={moveDefaultAction} className="flex">
                      <input type="hidden" name="dashboard" value={dashboard} />
                      <input type="hidden" name="id" value={r.id} />
                      <button type="submit" name="direction" value="up" disabled={at === 0} className={iconButton} aria-label={`Apply ${r.name} earlier`} title="Applies first">
                        <ChevronUp className="h-4 w-4" aria-hidden />
                      </button>
                      <button type="submit" name="direction" value="down" disabled={at === ofKind.length - 1} className={iconButton} aria-label={`Apply ${r.name} later`} title="Applies later">
                        <ChevronDown className="h-4 w-4" aria-hidden />
                      </button>
                    </form>
                  ) : null}
                  <ButtonLink variant="secondary" href={`/admin/dashboards/edit?${new URLSearchParams({ dashboard, target: r.target })}`} aria-label={`Edit the layout for ${who}`}>
                    Edit
                  </ButtonLink>
                  <ConfirmButton action={deleteDefaultAction.bind(null, dashboard, r.id)} label="Remove" variant="ghost" ariaLabel={`Remove the layout for ${who}`} confirm={`Remove the standard layout for ${who}? The people it applied to get the next one that applies.`} />
                </div>
              </Td>
            </tr>
          );
        })}
      </Table>
      <p className="text-xs text-sd-muted">When a person is in several groups with a layout, the higher one in the list applies (the arrows change it); the same for roles.</p>
      <Card className="p-4">
        <form action="/admin/dashboards/edit" className="flex flex-wrap items-end gap-2">
          <input type="hidden" name="dashboard" value={dashboard} />
          <label className="text-sm">
            <span className="mb-1 block text-[0.8125rem] text-sd-muted">Set a standard layout for</span>
            <select name="target" required className="h-9 min-w-64 rounded-md border border-sd-input bg-white px-2 text-sm">
              <option value="">Choose who it is for</option>
              {set.has("everyone") ? null : <option value="everyone">Everyone</option>}
              <optgroup label="Technician groups">
                {groups
                  .filter((g) => !set.has(`group:${g.id}`))
                  .map((g) => (
                    <option key={g.id} value={`group:${g.id}`}>
                      {g.name}
                    </option>
                  ))}
              </optgroup>
              <optgroup label="Roles">
                {roles
                  .filter((r) => !set.has(`role:${r.id}`))
                  .map((r) => (
                    <option key={r.id} value={`role:${r.id}`}>
                      {r.name}
                    </option>
                  ))}
              </optgroup>
            </select>
          </label>
          <button type="submit" className="inline-flex h-9 items-center rounded-md bg-indigo-600 px-3 text-sm font-medium text-white hover:bg-indigo-700">
            Arrange its layout
          </button>
        </form>
      </Card>
    </div>
  );
}
