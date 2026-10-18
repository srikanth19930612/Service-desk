import Link from "next/link";
import { redirect } from "next/navigation";
import { Badge, ButtonLink, Card, PageHeader, Table, Td } from "@/components/ui";
import { can, requireUser } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { formatDateTime } from "@/lib/time";
import { saveMaintenanceAction } from "./actions";
import { MaintenanceForm } from "./maintenance-form";
import { loadMaintenanceOptions } from "./options";

export default async function MaintenancePage({ searchParams }: PageProps<"/maintenance">) {
  const user = await requireUser();
  if (!can(user, "maintenance", "view")) redirect("/forbidden");
  const adding = (await searchParams).new === "1" && can(user, "maintenance", "edit");
  const rows = await db.maintenanceSchedule.findMany({ orderBy: [{ isActive: "desc" }, { nextRunAt: "asc" }], include: { requester: { select: { name: true } } } });
  return (
    <div className="space-y-4">
      <PageHeader
        title="Preventive maintenance"
        description="Routine work raised on a schedule as requests or changes, so nothing is forgotten."
        actions={
          <div className="flex flex-wrap gap-2">
            <ButtonLink href="/maintenance/calendar" variant="secondary">
              Calendar
            </ButtonLink>
            {can(user, "maintenance", "edit") && !adding ? <ButtonLink href="/maintenance?new=1">New schedule</ButtonLink> : null}
          </div>
        }
      />
      {adding ? (
        <Card className="p-5">
          <h2 className="mb-4 font-semibold">New schedule</h2>
          <MaintenanceForm action={saveMaintenanceAction.bind(null, null)} options={await loadMaintenanceOptions()} values={{}} requester={{ id: user.id, name: user.name, email: user.email }} submitLabel="Add schedule" />
        </Card>
      ) : null}
      <Table head={["Name", "Raises", "Next run", "Last run", "Runs", "Status"]} empty="No schedules yet.">
        {rows.map((m) => (
          <tr key={m.id}>
            <Td>
              <Link href={`/maintenance/${m.id}`} className="font-medium text-indigo-700 hover:underline">
                {m.name}
              </Link>
              <div className="text-xs text-slate-500">{m.subject}</div>
            </Td>
            <Td>{m.kind === "CHANGE" ? "Change" : m.kind === "TASK" ? "Task" : "Request"}</Td>
            <Td className="whitespace-nowrap">{m.nextRunAt ? formatDateTime(m.nextRunAt) : "—"}</Td>
            <Td className="whitespace-nowrap">{m.lastRunAt ? formatDateTime(m.lastRunAt) : "Never"}</Td>
            <Td className="tabular-nums">{m.runCount}</Td>
            <Td>{m.isActive ? (m.nextRunAt ? <Badge color="#16a34a">Active</Badge> : <Badge color="#94a3b8">Finished</Badge>) : <Badge>Paused</Badge>}</Td>
          </tr>
        ))}
      </Table>
    </div>
  );
}
