import Link from "next/link";
import { redirect } from "next/navigation";
import { CalendarDays, ChevronDown, List, Network, Settings, StickyNote } from "lucide-react";
import type { Prisma } from "@/generated/prisma/client";
import { ListScreen, listToolButton, ModuleIcon, NewSplitButton, Paging, RecordCell, rowIconLink, TaskRing, ViewSelector } from "@/components/screens";
import { BulkForm, ToolbarSearch } from "@/components/screens-client";
import { SelectAll } from "@/components/select-all";
import { Badge, Table, Td, cx } from "@/components/ui";
import { can, requireUser } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { releaseWhereFor } from "@/lib/releases/scope";
import { RELEASE_STAGE_ICON, RELEASE_STAGE_LABEL, type ReleaseStageKey } from "@/lib/releases/stages";
import { getSetting } from "@/lib/settings";
import { formatDateTime } from "@/lib/time";
import { bulkReleaseAction } from "./actions";
import { pageNumber, trailingRecordNumber } from "@/lib/record-number";

const VIEWS = { open: "Open releases", mine: "My releases", closed: "Closed releases", all: "All releases", trash: "Trash" } as const;
type View = keyof typeof VIEWS;
const PAGE_SIZE = 25;
/** The bulk form the toolbar buttons and row checkboxes belong to. */
const FORM = "releases-bulk";

const assignSelect = "mt-1 block h-[1.7333rem] w-full rounded border border-sd-input bg-white px-2 text-[0.8rem] text-sd-text focus:border-indigo-500 focus:outline-none";

export default async function ReleasesPage({ searchParams }: PageProps<"/releases">) {
  const user = await requireUser();
  const scope = releaseWhereFor(user, "view");
  if (!scope) redirect("/forbidden");
  const sp = await searchParams;
  const view = (typeof sp.view === "string" && sp.view in VIEWS ? sp.view : "open") as View;
  const q = typeof sp.q === "string" ? sp.q.trim() : "";
  const page = pageNumber(sp.page);
  const byView: Record<View, Prisma.ReleaseWhereInput> = {
    open: { completedAt: null },
    mine: { completedAt: null, OR: [{ managerId: user.id }, { engineerId: user.id }, { devHeadId: user.id }, { qaManagerId: user.id }, { uatOwnerId: user.id }, { reviewerId: user.id }] },
    closed: { completedAt: { not: null } },
    all: {},
    trash: {},
  };
  const deleteScope = releaseWhereFor(user, "delete");
  const editScope = releaseWhereFor(user, "edit");
  const canDelete = Boolean(deleteScope);
  const canCreate = can(user, "releases", "create");
  // Pick up and Assign change who works on a release, so they need the assign permission too.
  const canAssign = Boolean(editScope) && can(user, "releases", "assign");
  const bulk = view === "trash" ? canDelete : canDelete || canAssign;
  const base: Prisma.ReleaseWhereInput = view === "trash" ? (deleteScope ? { ...deleteScope, isDeleted: true } : { id: "-" }) : scope;
  const num = trailingRecordNumber(q);
  const search: Prisma.ReleaseWhereInput = q ? { OR: [{ title: { contains: q, mode: "insensitive" } }, ...(num ? [{ number: num }] : [])] } : {};
  const where: Prisma.ReleaseWhereInput = { AND: [base, byView[view], search] };
  const [rows, total, settings, templates, technicians] = await Promise.all([
    db.release.findMany({
      where,
      orderBy: { createdAt: "desc" },
      take: PAGE_SIZE,
      skip: (page - 1) * PAGE_SIZE,
      include: {
        status: { select: { name: true } },
        priority: { select: { name: true, color: true } },
        type: { select: { name: true } },
        category: { select: { name: true } },
        engineer: { select: { name: true } },
        tasks: { select: { status: true } },
      },
    }),
    db.release.count({ where }),
    getSetting("itsm"),
    canCreate ? db.releaseTemplate.findMany({ where: { isActive: true }, orderBy: [{ sortOrder: "asc" }, { name: "asc" }], select: { id: true, name: true } }) : [],
    bulk && canAssign && view !== "trash" ? db.user.findMany({ where: { userType: "TECHNICIAN", isActive: true }, orderBy: { name: "asc" }, select: { id: true, name: true } }) : [],
  ]);
  // The gear (edit) shows only on open rows the person may edit.
  const editable = new Set(
    editScope && view !== "trash" && rows.length
      ? (await db.release.findMany({ where: { AND: [editScope, { completedAt: null, id: { in: rows.map((r) => r.id) } }] }, select: { id: true } })).map((r) => r.id)
      : [],
  );
  const qs = (patch: Record<string, string | number>) => {
    const p = new URLSearchParams({ view, ...(q ? { q } : {}) });
    for (const [k, v] of Object.entries(patch)) p.set(k, String(v));
    return `?${p}`;
  };
  const personSelect = (name: string, label: string, none: string) => (
    <label className="block text-[0.8rem] text-sd-muted">
      {label}
      <select form={FORM} name={name} defaultValue="" className={assignSelect}>
        <option value="">Keep as it is</option>
        <option value="none">{none}</option>
        {technicians.map((t) => (
          <option key={t.id} value={t.id}>
            {t.name}
          </option>
        ))}
      </select>
    </label>
  );

  return (
    <ListScreen
      selector={
        <ViewSelector
          title={VIEWS[view]}
          label="Release views"
          current={view}
          views={(Object.keys(VIEWS) as View[]).filter((v) => v !== "trash" || deleteScope).map((v) => ({ key: v, label: VIEWS[v], href: `/releases${qs({ view: v, page: 1 })}` }))}
        />
      }
      right={
        // The list, or the release calendar (Phase 141); releases have no board.
        <nav aria-label="Layout" className="inline-flex h-[1.7333rem] divide-x divide-sd-input overflow-hidden rounded border border-sd-input bg-white">
          <Link href={`/releases${qs({ page: 1 })}`} aria-current="page" title="List view" className="flex w-[2rem] items-center justify-center bg-indigo-50 text-indigo-700">
            <List className="h-4 w-4" aria-hidden />
            <span className="sr-only">List</span>
          </Link>
          <Link href="/releases/calendar" title="Calendar view" className="flex w-[2rem] items-center justify-center text-sd-muted hover:bg-slate-50">
            <CalendarDays className="h-4 w-4" aria-hidden />
            <span className="sr-only">Calendar</span>
          </Link>
        </nav>
      }
      toolbar={
        <>
          <ToolbarSearch label="Search releases" value={q} keep={{ view }} />
          {canCreate ? (
            <NewSplitButton
              href="/releases/new"
              label="New release"
              templates={templates}
              templateHref={(id) => `/releases/new?template=${encodeURIComponent(id)}`}
              templatesLabel="New release from a template"
            />
          ) : null}
          {bulk && view === "trash" ? (
            <button type="submit" form={FORM} name="op" value="restore" className={listToolButton}>
              Restore
            </button>
          ) : null}
          {bulk && view !== "trash" && canDelete ? (
            <button type="submit" form={FORM} name="op" value="trash" className={listToolButton}>
              Delete
            </button>
          ) : null}
          {bulk && view !== "trash" && canAssign ? (
            <>
              <button type="submit" form={FORM} name="op" value="pickup" className={listToolButton}>
                Pick up
              </button>
              <details className="relative">
                <summary className={cx(listToolButton, "cursor-pointer list-none")}>
                  Assign
                  <ChevronDown className="h-3 w-3" aria-hidden />
                </summary>
                <div className="absolute left-0 top-full z-30 mt-1 w-72 space-y-2 rounded-md border border-sd-border bg-white p-3 shadow-lg">
                  {personSelect("managerId", "Release manager", "No release manager")}
                  {personSelect("engineerId", "Release engineer", "No release engineer")}
                  <button type="submit" form={FORM} name="op" value="assign" className={listToolButton}>
                    Assign
                  </button>
                </div>
              </details>
            </>
          ) : null}
        </>
      }
      paging={<Paging total={total} page={page} size={PAGE_SIZE} hrefFor={(n) => `/releases${qs({ page: n })}`} />}
    >
      {bulk ? <BulkForm id={FORM} action={bulkReleaseAction} confirm={{ trash: "Move the selected releases to the trash?" }} /> : null}
      <Table flush head={[bulk ? <SelectAll name="ids" form={FORM} label="Select all releases" /> : "", "Release", "Status", "Release engineer", "Tasks"]} empty="No releases here.">
        {rows.map((r) => {
          const ref = `${settings.releasePrefix}${r.number}`;
          const done = r.tasks.filter((t) => t.status === "COMPLETED").length;
          const StageIcon = RELEASE_STAGE_ICON[r.stage as ReleaseStageKey] ?? RELEASE_STAGE_ICON.submission;
          return (
            <tr key={r.id}>
              <Td className="w-[1%] whitespace-nowrap">
                <div className="flex items-center gap-1">
                  {bulk ? <input type="checkbox" form={FORM} name="ids" value={r.id} aria-label={`Select ${ref}`} className="mr-1 h-4 w-4 accent-indigo-600" /> : null}
                  {editable.has(r.id) ? (
                    <Link href={`/releases/${r.number}/edit`} aria-label={`Edit ${ref}`} title="Edit" className={rowIconLink}>
                      <Settings className="h-4 w-4" aria-hidden />
                    </Link>
                  ) : null}
                  <Link href={`/releases/${r.number}?tab=notes`} aria-label={`Notes of ${ref}`} title="Notes" className={rowIconLink}>
                    <StickyNote className="h-4 w-4" aria-hidden />
                  </Link>
                  <Link href={`/releases/${r.number}?tab=changes`} aria-label={`Associations of ${ref}`} title="Associations" className={rowIconLink}>
                    <Network className="h-4 w-4" aria-hidden />
                  </Link>
                </div>
              </Td>
              {/* From md up, w-full with max-w-0 gives the record column the free width and truncates its meta line; phones scroll sideways. */}
              <Td className="w-full md:max-w-0">
                <RecordCell
                  icon={<ModuleIcon module="release" />}
                  reference={ref}
                  title={r.title}
                  href={`/releases/${r.number}`}
                  meta={[
                    { label: "Priority", value: r.priority ? <Badge color={r.priority.color} shape="square">{r.priority.name}</Badge> : "-" },
                    { label: "Type", value: r.type?.name ?? "-" },
                    { label: "Scheduled end", value: r.scheduledEnd ? formatDateTime(r.scheduledEnd) : "-" },
                    { label: "Category", value: r.category?.name ?? "-" },
                  ]}
                />
              </Td>
              <Td className="w-48">
                <div className="text-[0.8667rem] text-sd-text">{r.status.name} /</div>
                <div className="mt-1 flex items-center gap-1 text-[0.8rem] text-sd-muted">
                  <StageIcon className="h-3 w-3 shrink-0" aria-hidden />
                  <span>{RELEASE_STAGE_LABEL[r.stage] ?? r.stage}</span>
                </div>
              </Td>
              <Td className="w-48 text-[0.8667rem] text-sd-text">{r.engineer?.name ?? "-"}</Td>
              <Td className="w-44 py-2">
                <TaskRing done={done} total={r.tasks.length} />
              </Td>
            </tr>
          );
        })}
      </Table>
    </ListScreen>
  );
}
