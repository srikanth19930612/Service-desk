import Link from "next/link";
import { Badge, PageHeader, Table, Td } from "@/components/ui";
import { requireAdmin } from "@/lib/auth/session";
import { ACTION_KIND_LIST, ACTION_KINDS, type ActionKind } from "@/lib/automation/actions";
import { db } from "@/lib/db";

export default async function CustomActionsPage({ searchParams }: PageProps<"/admin/custom-actions">) {
  await requireAdmin("admin.automation");
  const sp = await searchParams;
  const kind = ACTION_KIND_LIST.includes(sp.kind as ActionKind) ? (sp.kind as ActionKind) : null;
  const [rows, triggers, menu, timers] = await Promise.all([
    db.customAction.findMany({ where: kind ? { kind } : {}, orderBy: [{ kind: "asc" }, { name: "asc" }] }),
    db.trigger.findMany({ select: { name: true, actionIds: true } }),
    db.customMenuItem.groupBy({ by: ["actionId"], _count: true }),
    db.requestTimer.groupBy({ by: ["actionId"], where: { status: "RUNNING" }, _count: true }),
  ]);
  const usedBy = (id: string) => {
    const parts: string[] = [];
    const t = triggers.filter((x) => x.actionIds.includes(id)).length;
    if (t) parts.push(`${t} trigger${t === 1 ? "" : "s"}`);
    const m = menu.find((x) => x.actionId === id)?._count ?? 0;
    if (m) parts.push(`${m} menu item${m === 1 ? "" : "s"}`);
    const r = timers.find((x) => x.actionId === id)?._count ?? 0;
    if (r) parts.push(`${r} running timer${r === 1 ? "" : "s"}`);
    return parts.join(", ") || "—";
  };

  return (
    <div>
      <PageHeader
        title="Custom actions"
        description="Named steps that triggers, timers and the request page's Actions menu can run: send an email, set fields, add a task or checklist, ask for approval, call a webhook or wait."
      />
      <nav className="mb-3 flex flex-wrap gap-2 text-sm" aria-label="Kinds of action">
        <Link href="/admin/custom-actions" className={`rounded-md px-3 py-1 ${kind ? "hover:bg-slate-100" : "bg-indigo-50 text-indigo-800"}`}>
          All
        </Link>
        {ACTION_KIND_LIST.map((k) => (
          <Link key={k} href={`/admin/custom-actions?kind=${k}`} className={`rounded-md px-3 py-1 ${kind === k ? "bg-indigo-50 text-indigo-800" : "hover:bg-slate-100"}`}>
            {ACTION_KINDS[k]}s
          </Link>
        ))}
      </nav>
      <div className="mb-4 flex flex-wrap gap-2 text-sm">
        {ACTION_KIND_LIST.map((k) => (
          <Link key={k} href={`/admin/custom-actions/new?kind=${k}`} className="rounded-md border border-slate-300 bg-white px-3 py-1 hover:bg-slate-50">
            + {ACTION_KINDS[k]}
          </Link>
        ))}
      </div>
      <Table head={["Name", "Kind", "Used by", "Status"]}>
        {rows.length === 0 ? (
          <tr>
            <Td colSpan={4} className="text-slate-500">
              No custom actions yet.
            </Td>
          </tr>
        ) : null}
        {rows.map((r) => (
          <tr key={r.id} className="hover:bg-slate-50">
            <Td>
              <Link href={`/admin/custom-actions/${r.id}`} className="font-medium text-indigo-700 hover:underline">
                {r.name}
              </Link>
              {r.description ? <div className="text-xs text-slate-500">{r.description}</div> : null}
            </Td>
            <Td>{ACTION_KINDS[r.kind as ActionKind] ?? r.kind}</Td>
            <Td className="text-slate-600">{usedBy(r.id)}</Td>
            <Td>{r.isActive ? <Badge color="#16a34a">Active</Badge> : <Badge color="#94a3b8">Inactive</Badge>}</Td>
          </tr>
        ))}
      </Table>
    </div>
  );
}
