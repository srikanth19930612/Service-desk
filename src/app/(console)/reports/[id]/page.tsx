import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { ConfirmButton } from "@/components/action-form";
import { ButtonLink, PageHeader } from "@/components/ui";
import { can, requireUser } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { ReportConfigSchema } from "@/lib/reports/config";
import { paramsFromConfig } from "@/lib/reports/params";
import { runReport } from "@/lib/reports/run";
import { deleteReport } from "../actions";
import { ReportView } from "../report-view";
import { SaveReportForm } from "../save-form";
import { SchedulePanel } from "./schedule-panel";

export default async function SavedReportPage({ params }: PageProps<"/reports/[id]">) {
  const user = await requireUser();
  if (!can(user, "reports", "view")) redirect("/forbidden");
  const { id } = await params;
  const report = await db.report.findUnique({ where: { id }, include: { owner: { select: { name: true } } } });
  if (!report || (report.ownerId !== user.id && !report.isShared)) notFound();
  const parsed = ReportConfigSchema.safeParse(report.config);
  const isOwner = report.ownerId === user.id;
  const outcome = parsed.success ? await runReport(parsed.data, user) : ({ ok: false, error: "These saved settings can no longer be read. Build the report again." } as const);

  return (
    <div className="space-y-4">
      <Link href="/reports" className="text-sm text-indigo-700 hover:underline">
        ← Reports
      </Link>
      <PageHeader
        title={report.name}
        description={[report.description, isOwner ? null : `Shared by ${report.owner.name}`].filter(Boolean).join(" · ") || undefined}
        actions={
          <>
            {parsed.success ? (
              <ButtonLink href={`/reports/new?${paramsFromConfig(parsed.data)}&edit=${id}`} variant="secondary">
                Change settings
              </ButtonLink>
            ) : null}
            {isOwner || can(user, "reports", "delete") ? <ConfirmButton action={deleteReport.bind(null, id)} label="Delete" variant="ghost" confirm="Delete this report and its schedules?" /> : null}
          </>
        }
      />
      {parsed.success ? <ReportView outcome={outcome} config={parsed.data} /> : <ReportView outcome={outcome} config={ReportConfigSchema.parse({ dataset: "requests", type: "summary" })} />}
      {isOwner && parsed.success ? (
        <>
          <SaveReportForm id={id} config={parsed.data} name={report.name} description={report.description} isShared={report.isShared} submitLabel="Save name and sharing" />
          <SchedulePanel reportId={id} />
        </>
      ) : null}
    </div>
  );
}
