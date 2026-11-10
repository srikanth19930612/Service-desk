import Link from "next/link";
import { redirect } from "next/navigation";
import type { Prisma } from "@/generated/prisma/client";
import { RecordBoard } from "@/components/record-board";
import { ChevronDown, List, Settings, SquareKanban, StickyNote } from "lucide-react";
import { ListScreen, listToolButton, ModuleIcon, NewSplitButton, Paging, RecordCell, rowIconLink, TaskRing, ViewSelector } from "@/components/screens";
import { BulkForm, ToolbarSearch } from "@/components/screens-client";
import { SelectAll } from "@/components/select-all";
import { Badge, cx, Table, Td } from "@/components/ui";
import { can, requireUser } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { PROBLEM_STATUS_LABEL, PROBLEM_STATUSES } from "@/lib/problems/labels";
import { problemWhereFor } from "@/lib/problems/scope";
import { getSetting } from "@/lib/settings";
import { bulkProblemAction, moveProblemAction } from "./actions";
import { pageNumber, trailingRecordNumber } from "@/lib/record-number";

const VIEWS = {
  open: "Open problems",
  mine: "Assigned to me",
  unassigned: "Unassigned problems",
  known: "Known errors",
  closed: "Closed problems",
  all: "All problems",
  trash: "Trash",
} as const;
type View = keyof typeof VIEWS;
const PAGE_SIZE = 25;
const DONE = ["RESOLVED", "CLOSED", "CANCELLED"] as const;
/** The bulk form the toolbar buttons and row checkboxes belong to. */
const FORM = "problems-bulk";

const layoutLink = (on: boolean) => cx("flex w-[2rem] items-center justify-center", on ? "bg-indigo-50 text-indigo-700" : "text-slate-600 hover:bg-slate-50");
const assignSelect = "mt-1 block h-[1.7333rem] w-full rounded border border-sd-input bg-white px-2 text-[0.8rem] text-sd-text focus:border-indigo-500 focus:outline-none";

export default async function ProblemsPage({ searchParams }: PageProps<"/problems">) {
  const user = await requireUser();
  const scope = problemWhereFor(user, "view");
  if (!scope) redirect("/forbidden");
  const sp = await searchParams;
  const view = (typeof sp.view === "string" && sp.view in VIEWS ? sp.view : "open") as View;
  const q = typeof sp.q === "string" ? sp.q.trim() : "";
  const page = pageNumber(sp.page);
  const board = sp.layout === "board" && sp.view !== "trash";

  const byView: Record<View, Prisma.ProblemWhereInput> = {
    open: { status: { notIn: [...DONE] } },
    mine: { technicianId: user.id, status: { notIn: [...DONE] } },
    unassigned: { technicianId: null, status: { notIn: [...DONE] } },
    known: { knownError: true },
    closed: { status: { in: [...DONE] } },
    all: {},
    trash: {},
  };
  const deleteScope = problemWhereFor(user, "delete");
  const editScope = problemWhereFor(user, "edit");
  const canDelete = Boolean(deleteScope);
  const canCreate = can(user, "problems", "create");
  // Pick up and Assign need the assign permission on top of the edit scope, as on the record page.
  const canAssign = Boolean(editScope) && can(user, "problems", "assign");
  const bulk = !board && (view === "trash" ? canDelete : canDelete || canAssign);
  // The normal scopes hide deleted rows; the trash shows them within the delete scope.
  const base: Prisma.ProblemWhereInput = view === "trash" ? (deleteScope ? { ...deleteScope, isDeleted: true } : { id: "-" }) : scope;
  const num = trailingRecordNumber(q);
  const search: Prisma.ProblemWhereInput = q
    ? { OR: [{ title: { contains: q, mode: "insensitive" } }, ...(num ? [{ number: num }] : [])] }
    : {};
  const where: Prisma.ProblemWhereInput = { AND: [base, byView[view], search] };
  const [rows, total, settings, templates, people] = await Promise.all([
    db.problem.findMany({
      where,
      orderBy: { createdAt: "desc" },
      take: PAGE_SIZE,
      skip: (page - 1) * PAGE_SIZE,
      include: {
        priority: { select: { name: true, color: true } },
        template: { select: { name: true } },
        reportedBy: { select: { name: true } },
        tasks: { select: { status: true } },
      },
    }),
    db.problem.count({ where }),
    getSetting("itsm"),
    canCreate ? db.problemTemplate.findMany({ where: { isActive: true }, orderBy: [{ sortOrder: "asc" }, { name: "asc" }], select: { id: true, name: true } }) : [],
    bulk && canAssign && view !== "trash"
      ? Promise.all([
          db.user.findMany({ where: { userType: "TECHNICIAN", isActive: true }, orderBy: { name: "asc" }, select: { id: true, name: true } }),
          db.technicianGroup.findMany({ where: { isActive: true }, orderBy: { name: "asc" }, select: { id: true, name: true } }),
        ])
      : null,
  ]);
  // The gear (edit) shows only on rows the person may edit.
  const editable = new Set(
    editScope && view !== "trash" && rows.length
      ? (await db.problem.findMany({ where: { AND: [editScope, { id: { in: rows.map((r) => r.id) } }] }, select: { id: true } })).map((r) => r.id)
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
          label="Problem views"
          current={view}
          views={(Object.keys(VIEWS) as View[]).filter((v) => v !== "trash" || canDelete).map((v) => ({ key: v, label: VIEWS[v], href: `/problems${qs({ view: v, page: 1 })}` }))}
        />
      }
      right={
        <nav aria-label="Layout" className="inline-flex h-[1.7333rem] divide-x divide-sd-input overflow-hidden rounded border border-sd-input bg-white">
          <Link href={`/problems${qs({ layout: "list", page: 1 })}`} aria-current={!board ? "page" : undefined} title="List view" className={layoutLink(!board)}>
            <List className="h-4 w-4" aria-hidden />
            <span className="sr-only">List</span>
          </Link>
          <Link href={`/problems${qs({ layout: "board", page: 1 })}`} aria-current={board ? "page" : undefined} title="Board view" className={layoutLink(board)}>
            <SquareKanban className="h-4 w-4" aria-hidden />
            <span className="sr-only">Board</span>
          </Link>
        </nav>
      }
      toolbar={
        <>
          <ToolbarSearch label="Search problems" value={q} keep={{ view, layout: board ? "board" : "" }} />
          {canCreate ? (
            <NewSplitButton
              href="/problems/new"
              label="New problem"
              templates={templates}
              templateHref={(id) => `/problems/new?template=${encodeURIComponent(id)}`}
              templatesLabel="New problem from a template"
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
                    Technician
                    <select form={FORM} name="technicianId" defaultValue="" className={assignSelect}>
                      <option value="">Keep as it is</option>
                      <option value="none">Unassigned</option>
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
      paging={!board ? <Paging total={total} page={page} size={PAGE_SIZE} hrefFor={(n) => `/problems${qs({ page: n })}`} /> : null}
    >
      {board ? (
        <div className="p-4 md:p-6">
          <RecordBoard
            label="Problems by status"
            columns={await problemColumns(where, settings.problemPrefix, () => `/problems${qs({ layout: "list", page: 1 })}`)}
            move={can(user, "problems", "edit") ? { action: (id) => moveProblemAction.bind(null, id), options: PROBLEM_STATUSES.map((s) => ({ value: s, label: PROBLEM_STATUS_LABEL[s].label })) } : undefined}
          />
        </div>
      ) : (
        <>
          {bulk ? <BulkForm id={FORM} action={bulkProblemAction} confirm={{ trash: "Move the selected problems to the trash?" }} /> : null}
          <Table flush head={[bulk ? <SelectAll name="ids" form={FORM} label="Select all problems" /> : "", "Problems", "Status", "Tasks"]} empty="No problems here.">
            {rows.map((p) => {
              const ref = `${settings.problemPrefix}${p.number}`;
              const done = p.tasks.filter((t) => t.status === "COMPLETED").length;
              return (
                <tr key={p.id}>
                  <Td className="w-[1%] whitespace-nowrap">
                    <div className="flex items-center gap-1">
                      {bulk ? <input type="checkbox" form={FORM} name="ids" value={p.id} aria-label={`Select ${ref}`} className="mr-1 h-4 w-4 accent-indigo-600" /> : null}
                      {editable.has(p.id) ? (
                        <Link href={`/problems/${p.number}/edit`} aria-label={`Edit ${ref}`} title="Edit" className={rowIconLink}>
                          <Settings className="h-4 w-4" aria-hidden />
                        </Link>
                      ) : null}
                      <Link href={`/problems/${p.number}?tab=notes`} aria-label={`Notes of ${ref}`} title="Notes" className={rowIconLink}>
                        <StickyNote className="h-4 w-4" aria-hidden />
                      </Link>
                    </div>
                  </Td>
                  {/* From md up, w-full with max-w-0 gives the record column the free width and truncates its meta line; phones scroll sideways. */}
                  <Td className="w-full md:max-w-0">
                    <RecordCell
                      icon={<ModuleIcon module="problem" />}
                      reference={ref}
                      title={p.title}
                      href={`/problems/${p.number}`}
                      extra={p.knownError ? <span className="shrink-0 whitespace-nowrap rounded bg-amber-100 px-1.5 text-[0.8rem] leading-5 text-amber-800">Known error</span> : null}
                      meta={[
                        { label: "Priority", value: p.priority ? <Badge color={p.priority.color} shape="square">{p.priority.name}</Badge> : "-" },
                        { label: "Template", value: p.template?.name ?? "-" },
                        { label: "Reported by", value: p.reportedBy?.name ?? "-" },
                      ]}
                    />
                  </Td>
                  <Td className="w-40 whitespace-nowrap text-[0.8667rem] text-sd-text">{PROBLEM_STATUS_LABEL[p.status].label}</Td>
                  <Td className="w-44 py-2">
                    <TaskRing done={done} total={p.tasks.length} />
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

/** Board columns: every status, with the problems in it (closed ones only when they hold any). */
async function problemColumns(where: Prisma.ProblemWhereInput, prefix: string, more: (status: string) => string) {
  const counts = await db.problem.groupBy({ by: ["status"], where, _count: { _all: true } });
  const countOf = (s: string) => counts.find((c) => c.status === s)?._count._all ?? 0;
  const shown = PROBLEM_STATUSES.filter((s) => !DONE.includes(s as (typeof DONE)[number]) || countOf(s) > 0);
  return Promise.all(
    shown.map(async (s) => {
      const rows = await db.problem.findMany({
        where: { AND: [where, { status: s }] },
        orderBy: { createdAt: "desc" },
        take: PER_COLUMN,
        include: { priority: { select: { name: true, color: true } }, technician: { select: { name: true } } },
      });
      return {
        key: s,
        label: PROBLEM_STATUS_LABEL[s].label,
        count: countOf(s),
        moreHref: more(s),
        cards: rows.map((p) => ({
          id: p.id,
          ref: `${prefix}${p.number}`,
          title: p.title,
          href: `/problems/${p.number}`,
          meta: [p.technician?.name ?? "Unassigned", p.knownError ? "Known error" : ""].filter(Boolean).join(" · "),
          color: p.priority?.color,
          colorLabel: p.priority ? `Priority: ${p.priority.name}` : undefined,
        })),
      };
    }),
  );
}
