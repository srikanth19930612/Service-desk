import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { ConfirmButton } from "@/components/action-form";
import { Card, PageHeader } from "@/components/ui";
import { HistoryTab } from "@/components/work-tabs";
import { can, requireUser } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { formatDateTime } from "@/lib/time";
import { deleteMaintenanceAction, saveMaintenanceAction } from "../actions";
import { MaintenanceForm } from "../maintenance-form";
import { loadMaintenanceOptions } from "../options";

const HISTORY = {
  "maintenance.created": "Schedule added",
  "maintenance.updated": "Schedule changed",
  "maintenance.run": "Ran",
  "maintenance.failed": "Run failed",
};

export default async function MaintenanceSchedulePage({ params }: PageProps<"/maintenance/[id]">) {
  const user = await requireUser();
  if (!can(user, "maintenance", "view")) redirect("/forbidden");
  const { id } = await params;
  const m = await db.maintenanceSchedule.findUnique({ where: { id }, include: { requester: { select: { id: true, name: true, email: true } } } });
  if (!m) notFound();
  const canEdit = can(user, "maintenance", "edit");
  return (
    <div className="space-y-4">
      <Link href="/maintenance" className="text-sm text-indigo-700 hover:underline">
        ← Preventive maintenance
      </Link>
      <PageHeader
        title={m.name}
        description={`Next run ${m.nextRunAt ? formatDateTime(m.nextRunAt) : "none"} · ran ${m.runCount} time${m.runCount === 1 ? "" : "s"}`}
        actions={canEdit ? <ConfirmButton action={deleteMaintenanceAction.bind(null, id)} label="Delete" variant="ghost" confirm="Delete this schedule? Records it already raised stay." /> : null}
      />
      {canEdit ? (
        <Card className="p-5">
          <MaintenanceForm action={saveMaintenanceAction.bind(null, id)} options={await loadMaintenanceOptions()} values={m} requester={m.requester} submitLabel="Save schedule" />
        </Card>
      ) : null}
      <section>
        <h2 className="mb-2 font-semibold">History</h2>
        <HistoryTab entity={{ type: "MaintenanceSchedule", id }} labels={HISTORY} />
      </section>
    </div>
  );
}
