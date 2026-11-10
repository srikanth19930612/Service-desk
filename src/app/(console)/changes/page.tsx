import Link from "next/link";
import { redirect } from "next/navigation";
import type { Prisma } from "@/generated/prisma/client";
import { RecordBoard } from "@/components/record-board";
import { CalendarDays, ChevronDown, List, Network, Settings, SquareKanban, StickyNote } from "lucide-react";
import { ListScreen, listToolButton, ModuleIcon, NewSplitButton, Paging, RecordCell, rowIconLink, TaskRing, ViewSelector } from "@/components/screens";
import { BulkForm, ToolbarSearch } from "@/components/screens-client";
import { SelectAll } from "@/components/select-all";
import { Badge, cx, Table, Td } from "@/components/ui";
import { can, requireUser } from "@/lib/auth/session";
import { changeWhereFor } from "@/lib/changes/scope";
import { CHANGE_STAGE_ICON, CHANGE_STAGE_LABEL, CHANGE_STAGES, type ChangeStageKey } from "@/lib/changes/stages";
import { db } from "@/lib/db";
import { getSetting } from "@/lib/settings";
import { formatDateTime } from "@/lib/time";
import { bulkChangeAction } from "./actions";
import { pageNumber, trailingRecordNumber } from "@/lib/record-number";

const VIEWS = {
  open: "Open changes",
  mine: "My changes",
  cab: "Waiting for CAB",
  upcoming: "Scheduled changes",
  closed: "Closed changes",
  all: "All changes",
  trash: "Trash",
} as const;
type View = keyof typeof VIEWS;
const PAGE_SIZE = 25;
/** The bulk form the toolbar buttons and row checkboxes belong to. */
const FORM = "changes-bulk";

const layoutLink = (on: boolean) => cx("flex w-[2rem] items-center justify-center", on ? "bg-indigo-50 text-indigo-700" : "text-slate-600 hover:bg-slate-50");
const assignSelect = "mt-1 block h-[1.7333rem] w-full rounded border border-sd-input bg-white px-2 text-[0.8rem] text-sd-text focus:border-indigo-500 focus:outline-none";

export default async function ChangesPage({ searchParams }: PageProps<"/changes">) {
  const user = await requireUser();
  const scope = changeWhereFor(user, "view");
  if (!scope) redirect("/forbidden");
  const sp = await searchParams;
  const view = (typeof sp.view === "string" && sp.view in VIEWS ? sp.view : "open") as View;
  const q = typeof sp.q === "string" ? sp.q.trim() : "";
  const page = pageNumber(sp.page);
  const now = new Date();
  const board = sp.layout === "board" && sp.view !== "trash";

  const mine: Prisma.ChangeWhereInput = {
    OR: [{ ownerId: user.id }, { managerId: user.id }, { implementerId: user.id }, { reviewerId: user.id }, { uatOwnerId: user.id }, { requesterId: user.id }],
  };
  const byView: Record<View, Prisma.ChangeWhereInput> = {
    open: { completedAt: null },
    mine: { AND: [mine, { completedAt: null }] },
    cab: { cabStatus: "PENDING", completedAt: null },
    upcoming: { completedAt: null, scheduledEnd: { gte: now } },
    closed: { completedAt: { not: null } },
    all: {},
    trash: {},
  };
  const deleteScope = changeWhereFor(user, "delete");
  const editScope = changeWhereFor(user, "edit");
  const canDelete = Boolean(deleteScope);
  const canCreate = can(user, "changes", "create");
  // Pick up and Assign change who works on a change, so they need the assign permission too.
  const canAssign = Boolean(editScope) && can(user, "changes", "assign");
  const bulk = !board && (view === "trash" ? canDelete : canDelete || canAssign);
  const base: Prisma.ChangeWhereInput = view === "trash" ? (deleteScope ? { ...deleteScope, isDeleted: true } : { id: "-" }) : scope;
  const num = trailingRecordNumber(q);
  const search: Prisma.ChangeWhereInput = q ? { OR: [{ title: { contains: q, mode: "insensitive" } }, ...(num ? [{ number: num }] : [])] } : {};
  const where: Prisma.ChangeWhereInput = { AND: [base, byView[view], search] };
  const [rows, total, settings, templates, people] = await Promise.all([
    db.change.findMany({
      where,
      orderBy: view === "upcoming" ? { scheduledStart: "asc" } : { createdAt: "desc" },
      take: PAGE_SIZE,
      skip: (page - 1) * PAGE_SIZE,
      include: {
        changeType: { select: { name: true, color: true } },
        status: { select: { name: true } },
        priority: { select: { name: true, color: true } },
        template: { select: { name: true } },
        workflow: { select: { name: true } },
        tasks: { select: { status: true } },
      },
    }),
    db.change.count({ where }),
    getSetting("itsm"),
    canCreate ? db.changeTemplate.findMany({ where: { isActive: true }, orderBy: [{ sortOrder: "asc" }, { name: "asc" }], select: { id: true, name: true } }) : [],
    bulk && canAssign && view !== "trash"
      ? Promise.all([
          db.user.findMany({ where: { userType: "TECHNICIAN", isActive: true }, orderBy: { name: "asc" }, select: { id: true, name: true } }),
          db.technicianGroup.findMany({ where: { isActive: true }, orderBy: { name: "asc" }, select: { id: true, name: true } }),
        ])
      : null,
  ]);
  // The gear (edit) shows only on open rows the person may edit.
  const editable = new Set(
    editScope && view !== "trash" && rows.length
      ? (await db.change.findMany({ where: { AND: [editScope, { completedAt: null, id: { in: rows.map((r) => r.id) } }] }, select: { id: true } })).map((r) => r.id)
      : [],
  );
  const qs = (patch: Record<string, string | number>) => {
    const p = new URLSearchParams({ view, ...(q ? { q } : {}), ...(board ? { layout: "board" } : {}) });
    for (const [k, v] of Object.entries(patch)) p.set(k, String(v));
    return `?${p}`;
  };

  return (
    <ListScreen
      selector={
        <ViewSelector
          title={VIEWS[view]}
          label="Change views"
          current={view}
          views={(Object.keys(VIEWS) as View[]).filter((v) => v !== "trash" || deleteScope).map((v) => ({ key: v, label: VIEWS[v], href: `/changes${qs({ view: v, page: 1 })}` }))}
        />
      }
      right={
        <nav aria-label="Layout" className="inline-flex h-[1.7333rem] divide-x divide-sd-input overflow-hidden rounded border border-sd-input bg-white">
          <Link href={`/changes${qs({ layout: "list", page: 1 })}`} aria-current={!board ? "page" : undefined} title="List view" className={layoutLink(!board)}>
            <List className="h-4 w-4" aria-hidden />
            <span className="sr-only">List</span>
          </Link>
          <Link href={`/changes${qs({ layout: "board", page: 1 })}`} aria-current={board ? "page" : undefined} title="Board view" className={layoutLink(board)}>
            <SquareKanban className="h-4 w-4" aria-hidden />
            <span className="sr-only">Board</span>
          </Link>
          <Link href="/changes/calendar" title="Calendar" className={layoutLink(false)}>
            <CalendarDays className="h-4 w-4" aria-hidden />
            <span className="sr-only">Calendar</span>
          </Link>
        </nav>
      }
      toolbar={
        <>
          <ToolbarSearch label="Search changes" value={q} keep={{ view, layout: board ? "board" : "" }} />
          {canCreate ? (
            <NewSplitButton
              href="/changes/new"
              label="New change"
              templates={templates}
              templateHref={(id) => `/changes/new?template=${encodeURIComponent(id)}`}
              templatesLabel="New change from a template"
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
                  <label className="block text-[0.8rem] text-sd-muted">
                    Change owner
                    <select form={FORM} name="ownerId" defaultValue="" className={assignSelect}>
                      <option value="">Keep as it is</option>
                      <option value="none">No owner</option>
                      {people?.[0].map((t) => (
                        <option key={t.id} value={t.id}>
                          {t.name}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label className="block text-[0.8rem] text-sd-muted">
                    Group
                    <select form={FORM} name="groupId" defaultValue="" className={assignSelect}>
                      <option value="">Keep as it is</option>
                      <option value="none">No group</option>
                      {people?.[1].map((g) => (
                        <option key={g.id} value={g.id}>
                          {g.name}
                        </option>
                      ))}
                    </select>
                  </label>
                  <button type="submit" form={FORM} name="op" value="assign" className={listToolButton}>
                    Assign
                  </button>
                </div>
              </details>
            </>
          ) : null}
        </>
      }
      paging={!board ? <Paging total={total} page={page} size={PAGE_SIZE} hrefFor={(n) => `/changes${qs({ page: n })}`} /> : null}
    >
      {board ? (
        <div className="p-4 md:p-6">
          <p className="mb-2 text-xs text-slate-500">Changes move between stages from their own page, where each stage&apos;s tasks and approvals are checked.</p>
          <RecordBoard label="Changes by stage" columns={await changeColumns(where, settings.changePrefix, `/changes${qs({ layout: "list", page: 1 })}`)} />
        </div>
      ) : (
        <>
          {bulk ? <BulkForm id={FORM} action={bulkChangeAction} confirm={{ trash: "Move the selected changes to the trash?" }} /> : null}
          <Table flush head={[bulk ? <SelectAll name="ids" form={FORM} label="Select all changes" /> : "", "Changes", "Status", "Tasks"]} empty="No changes here.">
            {rows.map((c) => {
              const ref = `${settings.changePrefix}${c.number}`;
              const done = c.tasks.filter((t) => t.status === "COMPLETED").length;
              const StageIcon = CHANGE_STAGE_ICON[c.stage as ChangeStageKey] ?? CHANGE_STAGE_ICON.submission;
              return (
                <tr key={c.id}>
                  <Td className="w-[1%] whitespace-nowrap">
                    <div className="flex items-center gap-1">
                      {bulk ? <input type="checkbox" form={FORM} name="ids" value={c.id} aria-label={`Select ${ref}`} className="mr-1 h-4 w-4 accent-indigo-600" /> : null}
                      {editable.has(c.id) ? (
                        <Link href={`/changes/${c.number}/edit`} aria-label={`Edit ${ref}`} title="Edit" className={rowIconLink}>
                          <Settings className="h-4 w-4" aria-hidden />
                        </Link>
                      ) : null}
                      <Link href={`/changes/${c.number}?tab=notes`} aria-label={`Notes of ${ref}`} title="Notes" className={rowIconLink}>
                        <StickyNote className="h-4 w-4" aria-hidden />
                      </Link>
                      <Link href={`/changes/${c.number}?tab=links`} aria-label={`Associations of ${ref}`} title="Associations" className={rowIconLink}>
                        <Network className="h-4 w-4" aria-hidden />
                      </Link>
                    </div>
                  </Td>
                  {/* From md up, w-full with max-w-0 gives the record column the free width and truncates its meta line; phones scroll sideways. */}
                  <Td className="w-full md:max-w-0">
                    <RecordCell
                      icon={<ModuleIcon module="change" />}
                      reference={ref}
                      title={c.title}
                      href={`/changes/${c.number}`}
                      meta={[
                        { label: "Priority", value: c.priority ? <Badge color={c.priority.color} shape="square">{c.priority.name}</Badge> : "-" },
                        { label: "Change type", value: c.changeType ? <Badge color={c.changeType.color} shape="square">{c.changeType.name}</Badge> : "-" },
                        { label: "Template", value: c.template?.name ?? "-" },
                        { label: "Workflow", value: c.workflow.name },
                      ]}
                    />
                  </Td>
                  <Td className="w-48">
                    <div className="text-[0.8667rem] text-sd-text">{c.status.name}</div>
                    <div className="mt-1 flex items-center gap-1 text-[0.8rem] text-sd-muted">
                      <StageIcon className="h-3 w-3 shrink-0" aria-hidden />
                      <span>{CHANGE_STAGE_LABEL[c.stage] ?? c.stage}</span>
                    </div>
                  </Td>
                  <Td className="w-44 py-2">
                    <TaskRing done={done} total={c.tasks.length} />
                  </Td>
                </tr>
              );
            })}
          </Table>
        </>
      )}
    </ListScreen>
  );
}

const PER_COLUMN = 25;

/** Board columns: one per stage, with the changes in it. */
async function changeColumns(where: Prisma.ChangeWhereInput, prefix: string, listHref: string) {
  const counts = await db.change.groupBy({ by: ["stage"], where, _count: { _all: true } });
  const countOf = (s: string) => counts.find((c) => c.stage === s)?._count._all ?? 0;
  return Promise.all(
    CHANGE_STAGES.filter((s) => s.key !== "close" || countOf(s.key) > 0).map(async (s) => {
      const rows = await db.change.findMany({
        where: { AND: [where, { stage: s.key }] },
        orderBy: { createdAt: "desc" },
        take: PER_COLUMN,
        include: { status: { select: { name: true } }, risk: { select: { name: true, color: true } }, owner: { select: { name: true } } },
      });
      return {
        key: s.key,
        label: s.label,
        count: countOf(s.key),
        moreHref: listHref,
        cards: rows.map((c) => ({
          id: c.id,
          ref: `${prefix}${c.number}`,
          title: c.title,
          href: `/changes/${c.number}`,
          meta: [c.status.name, c.owner?.name, c.scheduledStart ? `starts ${formatDateTime(c.scheduledStart)}` : ""].filter(Boolean).join(" · "),
          color: c.risk?.color,
          colorLabel: c.risk ? `Risk: ${c.risk.name}` : undefined,
        })),
      };
    }),
  );
}
