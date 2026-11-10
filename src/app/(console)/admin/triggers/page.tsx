import Link from "next/link";
import { Badge, Button, PageHeader, Table, Td } from "@/components/ui";
import { requireAdmin } from "@/lib/auth/session";
import { db } from "@/lib/db";

export default async function TriggersPage() {
  await requireAdmin("admin.automation");
  const [rows, actions] = await Promise.all([
    db.trigger.findMany({ orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }], include: { site: { select: { name: true } } } }),
    db.customAction.findMany({ select: { id: true, name: true } }),
  ]);
  const names = new Map(actions.map((a) => [a.id, a.name]));
  const when = (t: (typeof rows)[number]) => [t.onCreate ? "created" : "", t.onUpdate ? "edited" : "", t.onDelete ? "trashed" : ""].filter(Boolean).join(", ");
  return (
    <div>
      <PageHeader
        title="Triggers"
        description="Run custom actions when a request is created, edited or moved to the trash and matches the conditions."
        actions={
          <Link href="/admin/triggers/new">
            <Button>New trigger</Button>
          </Link>
        }
      />
      <Table head={["Trigger", "Runs when", "Applies to", "Actions", "Status"]}>
        {rows.length === 0 ? (
          <tr>
            <Td colSpan={5} className="text-slate-500">
              No triggers yet.
            </Td>
          </tr>
        ) : null}
        {rows.map((t) => (
          <tr key={t.id} className="hover:bg-slate-50">
            <Td>
              <Link href={`/admin/triggers/${t.id}`} className="font-medium text-indigo-700 hover:underline">
                {t.name}
              </Link>
              {t.description ? <div className="text-xs text-slate-500">{t.description}</div> : null}
            </Td>
            <Td>
              {when(t)}
              {t.executeDuring === "WITHIN_HOURS" ? " (operational hours)" : t.executeDuring === "OUTSIDE_HOURS" ? " (outside operational hours)" : ""}
            </Td>
            <Td className="text-slate-600">
              {t.kind === "INCIDENT" ? "Incidents" : t.kind === "SERVICE_REQUEST" ? "Service requests" : "All requests"}
              {t.site ? `, ${t.site.name}` : ""}
            </Td>
            <Td className="text-slate-600">{t.actionIds.map((id) => names.get(id) ?? "?").join(", ")}</Td>
            <Td>{t.isActive ? <Badge color="#16a34a">Active</Badge> : <Badge color="#94a3b8">Inactive</Badge>}</Td>
          </tr>
        ))}
      </Table>
    </div>
  );
}
