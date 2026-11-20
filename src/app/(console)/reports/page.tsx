import Link from "next/link";
import { redirect } from "next/navigation";
import { ActionForm, ConfirmButton, FieldError } from "@/components/action-form";
import { ButtonLink, Card, Input, PageHeader } from "@/components/ui";
import { can, requireUser } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { availableDatasets, DATASETS } from "@/lib/reports/datasets";
import { LIBRARY, LIBRARY_FOLDERS } from "@/lib/reports/library";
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

  return (
    <div className="space-y-6">
      <PageHeader
        title="Reports"
        description="Ready-made reports and your own. Every report only counts what you are allowed to see."
        actions={
          <>
            {can(user, "admin.data", "manage") ? (
              <ButtonLink href="/reports/settings" variant="secondary">
                Report settings
              </ButtonLink>
            ) : null}
            {can(user, "reports", "create") ? <ButtonLink href="/reports/new">New report</ButtonLink> : null}
          </>
        }
      />
      <section className="space-y-4">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <h2 className="font-semibold">My reports</h2>
          {can(user, "reports", "create") ? (
            <ActionForm action={createFolderAction} submitLabel="Add folder" className="flex flex-wrap items-end gap-2">
              <label className="text-sm">
                <span className="mb-1 block text-slate-600">New folder</span>
                <Input name="name" maxLength={80} aria-label="New folder name" />
              </label>
              <FieldError name="name" />
            </ActionForm>
          ) : null}
        </div>
        {mine.length === 0 && folders.length === 0 ? <p className="text-sm text-slate-500">No saved reports yet. Open one below or build your own, then save it.</p> : null}
        {folders.map((f) => (
          <div key={f.id}>
            <div className="mb-1 flex items-center justify-between gap-2">
              <h3 className="text-sm font-semibold text-slate-700">{f.name}</h3>
              <ConfirmButton action={deleteFolderAction.bind(null, f.id)} label="Delete folder" variant="ghost" confirm={`Delete the folder "${f.name}"? Its reports stay, unfiled.`} />
            </div>
            <ReportList rows={mine.filter((r) => r.folderId === f.id)} folders={folders} empty="No reports in this folder." />
          </div>
        ))}
        {mine.some((r) => !r.folderId) || folders.length === 0 ? (
          <div>
            {folders.length ? <h3 className="mb-1 text-sm font-semibold text-slate-700">Not in a folder</h3> : null}
            <ReportList rows={mine.filter((r) => !r.folderId)} folders={folders} empty="" />
          </div>
        ) : null}
      </section>
      {shared.length ? (
        <section>
          <h2 className="mb-2 font-semibold">Shared with me</h2>
          <ReportList rows={shared} folders={[]} empty="" showOwner />
        </section>
      ) : null}
      <section className="space-y-4">
        <h2 className="font-semibold">
          Report library <span className="text-sm font-normal text-slate-500">· {library.length} ready-made reports</span>
        </h2>
        <div className="grid gap-4 md:grid-cols-2">
          {byFolder.map((f) => (
            <Card key={f} className="p-4">
              <h3 className="mb-2 text-sm font-semibold">{f}</h3>
              <ul className="space-y-1.5 text-sm">
                {library
                  .filter((l) => l.folder === f)
                  .map((l) => (
                    <li key={l.key}>
                      <Link href={`/reports/lib/${l.key}`} className="text-indigo-700 hover:underline">
                        {l.name}
                      </Link>
                      <span className="text-slate-500"> · {l.description}</span>
                    </li>
                  ))}
              </ul>
            </Card>
          ))}
          {/* Phase 247: the reference's Request Timespent reports, worked out from each request's history. */}
          {allowed.has("requests") ? (
            <Card className="p-4">
              <h3 className="mb-2 text-sm font-semibold">Request time spent</h3>
              <ul className="space-y-1.5 text-sm">
                {(
                  [
                    ["status", "Total time elapsed under each status", "How long requests stayed in each status."],
                    ["group", "Total time elapsed under each group", "How long requests stayed with each group, on hold left out."],
                    ["technician", "Total time elapsed under each technician", "How long requests stayed with each technician, unassigned included."],
                  ] as const
                ).map(([by, title, about]) => (
                  <li key={by}>
                    <Link href={`/reports/time-elapsed?by=${by}`} className="text-indigo-700 hover:underline">
                      {title}
                    </Link>
                    <span className="text-slate-500"> · {about}</span>
                  </li>
                ))}
                {/* Phase 271: each change one by one. */}
                {(
                  [
                    ["status", "Time elapsed by changes in status", "Each status a request was in, from when to when, and who changed it."],
                    ["group", "Time elapsed by changes in group", "Each group a request was with, from when to when, and who changed it."],
                    ["technician", "Time elapsed by changes in technician", "Each technician a request was with, from when to when, and who changed it."],
                  ] as const
                ).map(([by, title, about]) => (
                  <li key={`changes-${by}`}>
                    <Link href={`/reports/time-elapsed?view=changes&by=${by}`} className="text-indigo-700 hover:underline">
                      {title}
                    </Link>
                    <span className="text-slate-500"> · {about}</span>
                  </li>
                ))}
                {/* Phase 265: the reference's on-hold reports. */}
                {(
                  [
                    ["time", "Time elapsed under on-hold status", "How long requests were on hold, with the group and technician meanwhile."],
                    ["periods", "Detailed on-hold time periods", "Each time a request was on hold, from when to when."],
                  ] as const
                ).map(([view, title, about]) => (
                  <li key={view}>
                    <Link href={`/reports/on-hold?view=${view}`} className="text-indigo-700 hover:underline">
                      {title}
                    </Link>
                    <span className="text-slate-500"> · {about}</span>
                  </li>
                ))}
              </ul>
            </Card>
          ) : null}
        </div>
      </section>
    </div>
  );
}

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
    <ul className="divide-y divide-slate-100 rounded-lg border border-slate-200 bg-white">
      {rows.map((r) => (
        <li key={r.id} className="flex flex-wrap items-center justify-between gap-2 px-4 py-2.5 text-sm">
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
