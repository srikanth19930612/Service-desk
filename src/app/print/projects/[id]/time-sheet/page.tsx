// A project's time sheet laid out for paper (the reference's "Export as PDF"): the same summary
// as the project's Time tab, for the people who may see the project.
import { notFound, redirect } from "next/navigation";
import { PrintButton } from "@/components/print-button";
import { TimeSheetSummary } from "@/components/work-tabs";
import { requireUser } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { projectAccess, projectRef } from "@/lib/projects/service";
import { formatDateTime } from "@/lib/time";

export default async function PrintProjectTimeSheetPage({ params }: PageProps<"/print/projects/[id]/time-sheet">) {
  const user = await requireUser();
  if (user.userType !== "TECHNICIAN") redirect("/portal");
  const { id } = await params;
  const access = await projectAccess(user, id);
  const p = access ? await db.project.findUnique({ where: { id }, select: { number: true, title: true } }) : null;
  if (!p) notFound();
  return (
    <main className="mx-auto max-w-3xl bg-white p-6 text-sm text-slate-900 print:p-0">
      <div className="mb-4 flex items-start justify-between gap-4">
        <div>
          <p className="text-xs text-slate-500">
            {await projectRef(p.number)} · {p.title}
          </p>
          <h1 className="text-xl font-semibold">Time sheet</h1>
          <p className="text-xs text-slate-500">As of {formatDateTime(new Date())}</p>
        </div>
        <PrintButton />
      </div>
      <TimeSheetSummary where={{ projectId: id }} />
    </main>
  );
}
