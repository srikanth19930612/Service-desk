import { CalendarDays, List } from "lucide-react";
import Link from "next/link";
import { redirect } from "next/navigation";
import { ListScreen, NewSplitButton, Paging, rowTitleLink, ViewSelector } from "@/components/screens";
import { Badge, Card, Table, Td } from "@/components/ui";
import { can, requireUser } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { formatDateTime } from "@/lib/time";
import { saveMaintenanceAction } from "./actions";
import { MaintenanceForm } from "./maintenance-form";
import { loadMaintenanceOptions } from "./options";
import { pageNumber } from "@/lib/record-number";

const PAGE_SIZE = 25;

export default async function MaintenancePage({ searchParams }: PageProps<"/maintenance">) {
  const user = await requireUser();
  if (!can(user, "maintenance", "view")) redirect("/forbidden");
  const sp = await searchParams;
  const canEdit = can(user, "maintenance", "edit");
  const adding = sp.new === "1" && canEdit;
  const page = pageNumber(sp.page);
  const [rows, total] = await Promise.all([
    db.maintenanceSchedule.findMany({
      orderBy: [{ isActive: "desc" }, { nextRunAt: "asc" }, { id: "asc" }],
      include: { requester: { select: { name: true } } },
      take: PAGE_SIZE,
      skip: (page - 1) * PAGE_SIZE,
    }),
    db.maintenanceSchedule.count(),
  ]);
  return (
    <ListScreen
      selector={<ViewSelector title="Preventive maintenance" label="Maintenance views" />}
      right={
        <nav aria-label="Layout" className="inline-flex h-[1.6667rem] items-stretch divide-x divide-sd-input rounded border border-sd-input bg-white">
          <Link href="/maintenance" aria-current="page" title="List" className="inline-flex w-[1.8rem] items-center justify-center rounded-l-[3px] bg-indigo-50 text-indigo-700">
            <List className="h-4 w-4" aria-hidden />
            <span className="sr-only">List</span>
          </Link>
          <Link href="/maintenance/calendar" title="Calendar" className="inline-flex w-[1.8rem] items-center justify-center rounded-r-[3px] text-slate-600 hover:bg-slate-50">
            <CalendarDays className="h-4 w-4" aria-hidden />
            <span className="sr-only">Calendar</span>
          </Link>
        </nav>
      }
      toolbar={canEdit && !adding ? <NewSplitButton href="/maintenance?new=1" label="New schedule" /> : null}
      paging={<Paging total={total} page={page} size={PAGE_SIZE} hrefFor={(n) => `/maintenance?page=${n}`} />}
    >
      {adding ? (
        <Card className="m-4 p-5 md:m-6">
          <h2 className="mb-4 font-semibold">New schedule</h2>
          <MaintenanceForm action={saveMaintenanceAction.bind(null, null)} options={await loadMaintenanceOptions(user)} values={{}} requester={{ id: user.id, name: user.name, email: user.email }} submitLabel="Add schedule" />
        </Card>
      ) : null}
      <Table flush head={["Name", "Raises", "Next run", "Last run", "Runs", "Status"]} empty="No schedules yet.">
        {rows.map((m) => (
          <tr key={m.id}>
            <Td>
              <Link href={`/maintenance/${m.id}`} className={rowTitleLink}>
                {m.name}
              </Link>
              <div className="text-[0.8rem] text-sd-muted">{m.subject}</div>
            </Td>
            <Td>{m.kind === "CHANGE" ? "Change" : m.kind === "TASK" ? "Task" : "Request"}</Td>
            <Td className="whitespace-nowrap">{m.nextRunAt ? formatDateTime(m.nextRunAt) : "—"}</Td>
            <Td className="whitespace-nowrap">{m.lastRunAt ? formatDateTime(m.lastRunAt) : "Never"}</Td>
            <Td className="tabular-nums">{m.runCount}</Td>
            <Td>{m.isActive ? (m.nextRunAt ? <Badge color="#16a34a">Active</Badge> : <Badge color="#94a3b8">Finished</Badge>) : <Badge>Paused</Badge>}</Td>
          </tr>
        ))}
      </Table>
    </ListScreen>
  );
}
