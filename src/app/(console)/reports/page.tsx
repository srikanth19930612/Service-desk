import { Folder, FolderPlus } from "lucide-react";
import Link from "next/link";
import { redirect } from "next/navigation";
import { ActionForm, ConfirmButton, FieldError } from "@/components/action-form";
import { ListScreen, toolButton } from "@/components/screens";
import { ButtonLink, cx, Input } from "@/components/ui";
import { can, requireUser } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { availableDatasets, DATASETS } from "@/lib/reports/datasets";
import { LIBRARY, LIBRARY_FOLDERS } from "@/lib/reports/library";
import { ReportLibrary, type ReportGroup } from "./report-library";
import { createFolderAction, deleteFolderAction, moveReportAction } from "./actions";

export default async function ReportsPage() {
  const user = await requireUser();
  if (!can(user, "reports", "view")) redirect("/forbidden");
  const allowed = new Set(availableDatasets(user).map((d) => d.key));
  const [saved, folders] = await Promise.all([
    db.report.findMany({
      where: { OR: [{ ownerId: user.id }, { isShared: true }] },
      orderBy: { name: "asc" },
      include: { owner: { select: { name: true } }, _count: { select: { schedules: true } } },
    }),
    db.reportFolder.findMany({ where: { ownerId: user.id }, orderBy: { name: "asc" } }),
  ]);
  // Folders are the owner's own; shared reports from others are listed apart.
  const mine = saved.filter((r) => r.ownerId === user.id);
  const shared = saved.filter((r) => r.ownerId !== user.id);
  const library = LIBRARY.filter((l) => allowed.has(l.config.dataset));
  const byFolder = LIBRARY_FOLDERS.filter((f) => library.some((l) => l.folder === f));

  const groups: ReportGroup[] = byFolder.map((f) => ({ name: f, items: library.filter((l) => l.folder === f).map((l) => ({ href: `/reports/lib/${l.key}`, name: l.name, about: l.description })) }));
  // Phase 247: the reference's Request Timespent reports, worked out from each request's history.
  if (allowed.has("requests")) groups.push({ name: "Request time spent", items: TIME_SPENT });
  const create = can(user, "reports", "create");
  const unfiled = mine.filter((r) => !r.folderId);

  return (
    <ListScreen
      selector={
        <div className="min-w-0">
          <h1 className="text-[1.25rem] font-semibold tracking-[-0.02em] text-sd-title">Reports</h1>
          <p className="mt-0.5 text-[0.8667rem] text-sd-muted">Ready-made reports and your own. Every report only counts what you are allowed to see.</p>
        </div>
      }
      right={
        <>
          {create ? (
            <details data-menu className="relative">
              <summary className={cx(toolButton, "h-9 cursor-pointer list-none [&::-webkit-details-marker]:hidden")}>
                <FolderPlus className="h-4 w-4" aria-hidden />
                New folder
              </summary>
              <div className="absolute left-0 top-full z-30 mt-1.5 w-72 rounded-lg border border-sd-border bg-white p-4 shadow-pop sm:left-auto sm:right-0">
                <ActionForm action={createFolderAction} submitLabel="Add folder" className="space-y-3">
                  <label className="block text-[0.8125rem] text-sd-text">
                    A folder for your own reports
                    <Input name="name" maxLength={80} aria-label="New folder name" />
                  </label>
                  <FieldError name="name" />
                </ActionForm>
              </div>
            </details>
          ) : null}
          {can(user, "admin.data", "manage") ? (
            <ButtonLink href="/reports/settings" variant="secondary">
              Report settings
            </ButtonLink>
          ) : null}
          {create ? <ButtonLink href="/reports/new">New report</ButtonLink> : null}
        </>
      }
    >
      <div className="space-y-8 px-4 pb-6 pt-2 md:px-6">
        <section className="space-y-4">
          <h2 className="text-[1rem] font-semibold text-sd-title">My reports</h2>
          {mine.length === 0 && folders.length === 0 ? <p className="rounded-lg bg-sd-canvas px-4 py-3.5 text-[0.8667rem] text-sd-muted">No saved reports yet. Open one below or build your own, then save it.</p> : null}
          {folders.map((f) => (
            <div key={f.id}>
              <div className="mb-1.5 flex items-center justify-between gap-2">
                <h3 className="flex items-center gap-2 text-[0.8667rem] font-semibold text-sd-title">
                  <Folder className="h-4 w-4 text-indigo-600" aria-hidden />
                  {f.name}
                </h3>
                <ConfirmButton action={deleteFolderAction.bind(null, f.id)} label="Delete folder" variant="ghost" confirm={`Delete the folder "${f.name}"? Its reports stay, unfiled.`} />
              </div>
              <ReportList rows={mine.filter((r) => r.folderId === f.id)} folders={folders} empty="No reports in this folder." />
            </div>
          ))}
          {unfiled.length ? (
            <div>
              {folders.length ? <h3 className="mb-1.5 text-[0.8667rem] font-semibold text-sd-title">Not in a folder</h3> : null}
              <ReportList rows={unfiled} folders={folders} empty="" />
            </div>
          ) : null}
        </section>
        {shared.length ? (
          <section>
            <h2 className="mb-3 text-[1rem] font-semibold text-sd-title">Shared with me</h2>
            <ReportList rows={shared} folders={[]} empty="" showOwner />
          </section>
        ) : null}
        <ReportLibrary groups={groups} />
      </div>
    </ListScreen>
  );
}

/** Phases 247, 265 and 271: the reports on where a request's time went. */
const TIME_SPENT: ReportGroup["items"] = [
  { href: "/reports/time-elapsed?by=status", name: "Total time elapsed under each status", about: "How long requests stayed in each status." },
  { href: "/reports/time-elapsed?by=group", name: "Total time elapsed under each group", about: "How long requests stayed with each group, on hold left out." },
  { href: "/reports/time-elapsed?by=technician", name: "Total time elapsed under each technician", about: "How long requests stayed with each technician, unassigned included." },
  // Phase 271: each change one by one.
  { href: "/reports/time-elapsed?view=changes&by=status", name: "Time elapsed by changes in status", about: "Each status a request was in, from when to when, and who changed it." },
  { href: "/reports/time-elapsed?view=changes&by=group", name: "Time elapsed by changes in group", about: "Each group a request was with, from when to when, and who changed it." },
  { href: "/reports/time-elapsed?view=changes&by=technician", name: "Time elapsed by changes in technician", about: "Each technician a request was with, from when to when, and who changed it." },
  // Phase 265: the reference's on-hold reports.
  { href: "/reports/on-hold?view=time", name: "Time elapsed under on-hold status", about: "How long requests were on hold, with the group and technician meanwhile." },
  { href: "/reports/on-hold?view=periods", name: "Detailed on-hold time periods", about: "Each time a request was on hold, from when to when." },
];

type SavedRow = {
  id: string;
  name: string;
  ownerId: string;
  isShared: boolean;
  folderId: string | null;
  config: unknown;
  owner: { name: string };
  _count: { schedules: number };
};

function ReportList({ rows, folders, empty, showOwner = false }: { rows: SavedRow[]; folders: { id: string; name: string }[]; empty: string; showOwner?: boolean }) {
  if (!rows.length) return empty ? <p className="text-sm text-slate-500">{empty}</p> : null;
  return (
    <ul className="divide-y divide-sd-border overflow-hidden rounded-lg border border-sd-border bg-white">
      {rows.map((r) => (
        <li key={r.id} className="flex flex-wrap items-center justify-between gap-2 px-4 py-2.5 text-[0.8667rem] transition-colors hover:bg-indigo-50/40">
          <div className="min-w-0">
            <Link href={`/reports/${r.id}`} className="font-medium text-indigo-700 hover:underline">
              {r.name}
            </Link>
            <div className="text-xs text-slate-500">
              {DATASETS[(r.config as { dataset: string }).dataset]?.label ?? "Unknown data"}
              {showOwner ? ` · by ${r.owner.name}` : ""}
              {r.isShared ? " · shared" : ""}
              {r._count.schedules ? " · emailed on a schedule" : ""}
            </div>
          </div>
          {folders.length ? (
            <ActionForm action={moveReportAction.bind(null, r.id)} hideSubmit className="flex items-center gap-1">
              <select name="folderId" defaultValue={r.folderId ?? ""} aria-label={`Folder for ${r.name}`} className="rounded border border-slate-300 bg-white px-1 py-0.5 text-xs">
                <option value="">Not in a folder</option>
                {folders.map((f) => (
                  <option key={f.id} value={f.id}>
                    {f.name}
                  </option>
                ))}
              </select>
              <button className="rounded border border-slate-300 px-2 py-0.5 text-xs hover:bg-slate-50">Move</button>
            </ActionForm>
          ) : null}
        </li>
      ))}
    </ul>
  );
}
