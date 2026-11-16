// Phase 176: a project's Milestones tab, as the reference has it: its views (On track, Overdue,
// Completed on time, Completed with delay), the Template view's cards and a List view, search,
// Add and Quick add, Close, Pick up, Assign and Delete on the selected milestones, and the
// milestone order moved one place at a time. Phase 190: Delete moves milestones to the trash, and
// the Trashed milestones view (for people who may delete milestones) restores them or deletes
// them for good, narrowed by when they went.
import type { ReactNode } from "react";
import Link from "next/link";
import { ChevronDown, LayoutList, List, Search, Settings } from "lucide-react";
import { ActionForm, ConfirmButton } from "@/components/action-form";
import { RecordCell, TaskRing } from "@/components/screens";
import { BulkForm } from "@/components/screens-client";
import { SelectAll } from "@/components/select-all";
import { Badge, cx, Input, listToolButton, rowIconLink, Table, Td } from "@/components/ui";
import { inMilestoneView, isMilestoneView, MILESTONE_VIEWS, scheduleNote, type MilestoneView } from "@/lib/projects/milestone-list";
import type { TrashedMilestone } from "@/lib/projects/milestones";
import { seesMilestone, type ProjectAccess } from "@/lib/projects/service";
import { MILESTONE_TRASH_DAYS, TRASH_PERIODS, type TrashPeriod } from "@/lib/projects/trash";
import { formatDateTime } from "@/lib/time";
import { milestoneAction, moveMilestoneAction } from "../actions";
import { bulkMilestoneAction, trashedMilestoneAction } from "../milestone-actions";

const FORM = "milestone-bulk";
const TRASH_FORM = "milestone-trash";
const day = (d: Date | null) => (d ? d.toISOString().slice(0, 10) : "—");
const pill = (on: boolean) => cx("rounded-full px-3 py-1 text-[0.8125rem]", on ? "bg-indigo-50 font-medium text-indigo-700" : "text-sd-text hover:bg-slate-100");
const layoutLink = (on: boolean) => cx("flex w-[2rem] items-center justify-center", on ? "bg-indigo-50 text-indigo-700" : "text-slate-600 hover:bg-slate-50");
/** Phase 190: what Delete on the tab asks (the milestone page asks the same of one). */
const TRASH_QUESTION = `Move the selected milestones and their tasks to the trash? Dependencies between their tasks and other tasks, and their links to releases, are removed. They can be restored from Trashed milestones within ${MILESTONE_TRASH_DAYS} days.`;
const assignSelect = "mt-1 block h-[1.7333rem] w-full rounded border border-sd-input bg-white px-2 text-[0.8rem] text-sd-text focus:border-indigo-500 focus:outline-none";

export type MilestoneRow = {
  id: string;
  title: string;
  ownerId: string | null;
  done: boolean;
  sortOrder: number;
  dueDate: Date | null;
  projectedEnd: Date | null;
  actualEnd: Date | null;
  owner: { name: string } | null;
  status: { name: string; color: string | null };
  priority: { name: string; color: string | null } | null;
};
type TaskShape = { milestoneId: string | null; status: string };
/** Phase 190: how many milestones are in the trash, and in its own view the ones of the chosen period. */
export type MilestoneTrash = { count: number; period: TrashPeriod; rows: TrashedMilestone[] };

export function MilestonesTab({
  projectId,
  milestones,
  tasks,
  access,
  userId,
  members,
  params,
  today,
  zone,
  trash,
}: {
  projectId: string;
  /** In the project's milestone order, already narrowed to what the person sees. */
  milestones: MilestoneRow[];
  tasks: TaskShape[];
  access: ProjectAccess;
  userId: string;
  members: { value: string; label: string }[];
  params: Record<string, string | string[] | undefined>;
  today: string;
  zone: string;
  /** Null for people who may not delete milestones: they have no trash view. */
  trash: MilestoneTrash | null;
}) {
  const inTrash = Boolean(trash) && params.mview === "trash";
  const view: MilestoneView = isMilestoneView(params.mview) ? params.mview : "all";
  const table = params.mlayout === "table";
  const q = typeof params.mq === "string" ? params.mq.trim().slice(0, 100) : "";
  const keep = { tab: "milestones", ...(view !== "all" ? { mview: view } : {}), ...(table ? { mlayout: "table" } : {}), ...(q ? { mq: q } : {}) };
  const href = (patch: Record<string, string | null>) => {
    const p = new URLSearchParams(keep);
    for (const [k, v] of Object.entries(patch)) {
      if (v === null) p.delete(k);
      else p.set(k, v);
    }
    return `/projects/${projectId}?${p}`;
  };
  const counts = Object.fromEntries((Object.keys(MILESTONE_VIEWS) as MilestoneView[]).map((v) => [v, milestones.filter((m) => inMilestoneView(v, m, today, zone)).length]));
  const shown = milestones.filter((m) => inMilestoneView(view, m, today, zone) && (!q || m.title.toLowerCase().includes(q.toLowerCase())));
  const tasksOf = (id: string) => tasks.filter((t) => t.milestoneId === id);

  const canEdit = access.milestones.edit;
  const canDelete = access.milestones.delete;
  const bulk = canEdit || canDelete;
  const member = members.some((m) => m.value === userId);
  // Someone who sees only their own milestones cannot give one to someone else, or reorder them.
  const canAssign = canEdit && !access.limit;
  const canOrganize = canEdit && !access.limit && view === "all" && !q && milestones.length > 1;
  const editable = (m: MilestoneRow) => canEdit && seesMilestone(access, userId, m);

  const checkbox = (m: MilestoneRow) =>
    bulk ? <input type="checkbox" form={FORM} name="ids" value={m.id} aria-label={`Select ${m.title}`} className="h-4 w-4 accent-indigo-600" /> : null;
  const tasksCell = (m: MilestoneRow) => {
    const own = tasksOf(m.id);
    return <TaskRing done={own.filter((t) => t.status === "COMPLETED").length} total={own.length} />;
  };
  const endCell = (m: MilestoneRow) => {
    const note = scheduleNote(m, today, zone);
    return (
      <>
        <span className="block">{day(m.dueDate)}</span>
        {note ? <span className={cx("block text-xs", note.late ? "text-red-700" : "text-sd-muted")}>({note.text})</span> : null}
      </>
    );
  };

  const views = (
    <nav aria-label="Milestone views" className="flex flex-wrap gap-1">
      {(Object.keys(MILESTONE_VIEWS) as MilestoneView[]).map((v) => {
        const on = !inTrash && v === view;
        return (
          <Link key={v} href={inTrash ? `/projects/${projectId}?tab=milestones${v === "all" ? "" : `&mview=${v}`}` : href({ mview: v === "all" ? null : v })} aria-current={on ? "page" : undefined} className={pill(on)}>
            {MILESTONE_VIEWS[v]} <span className="tabular-nums text-sd-muted">{counts[v]}</span>
          </Link>
        );
      })}
      {trash ? (
        <Link href={`/projects/${projectId}?tab=milestones&mview=trash`} aria-current={inTrash ? "page" : undefined} className={pill(inTrash)}>
          Trashed milestones <span className="tabular-nums text-sd-muted">{trash.count}</span>
        </Link>
      ) : null}
    </nav>
  );
  if (trash && inTrash) return <TrashedView projectId={projectId} trash={trash} views={views} />;

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        {views}
        <nav aria-label="Milestone layout" className="inline-flex h-[1.7333rem] divide-x divide-sd-input overflow-hidden rounded border border-sd-input bg-white">
          <Link href={href({ mlayout: "table" })} aria-current={table ? "page" : undefined} title="List view" className={layoutLink(table)}>
            <List className="h-4 w-4" aria-hidden />
            <span className="sr-only">List view</span>
          </Link>
          <Link href={href({ mlayout: null })} aria-current={!table ? "page" : undefined} title="Template view" className={layoutLink(!table)}>
            <LayoutList className="h-4 w-4" aria-hidden />
            <span className="sr-only">Template view</span>
          </Link>
        </nav>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <form action={`/projects/${projectId}`} role="search" className="flex items-center gap-1">
          {Object.entries(keep)
            .filter(([k]) => k !== "mq")
            .map(([k, v]) => (
              <input key={k} type="hidden" name={k} value={v} />
            ))}
          <Search className="h-4 w-4 text-sd-muted" aria-hidden />
          <Input name="mq" defaultValue={q} placeholder="Search milestones" aria-label="Search milestones" className="h-[1.7333rem] w-48" />
        </form>
        {access.milestones.add ? (
          <Link href={`/projects/${projectId}/milestones/new`} className={listToolButton}>
            Add milestone
          </Link>
        ) : null}
        {canEdit ? (
          // Named apart from the project's own Close and Delete in the page header (Phase 184).
          <button type="submit" form={FORM} name="op" value="close" aria-label="Close selected milestones" className={listToolButton}>
            Close
          </button>
        ) : null}
        {canEdit && member ? (
          <button type="submit" form={FORM} name="op" value="pickup" aria-label="Pick up selected milestones" className={listToolButton}>
            Pick up
          </button>
        ) : null}
        {canAssign ? (
          <details className="relative">
            <summary className={cx(listToolButton, "cursor-pointer list-none")}>
              Assign owner
              <ChevronDown className="h-3 w-3" aria-hidden />
            </summary>
            <div className="absolute left-0 top-full z-30 mt-1 w-64 space-y-2 rounded-md border border-sd-border bg-white p-3 shadow-lg">
              <label className="block text-[0.8rem] text-sd-muted">
                Owner
                <select form={FORM} name="ownerId" defaultValue="" className={assignSelect}>
                  <option value="none">Nobody</option>
                  {members.map((m) => (
                    <option key={m.value} value={m.value}>
                      {m.label}
                    </option>
                  ))}
                </select>
              </label>
              <button type="submit" form={FORM} name="op" value="assign" className={listToolButton}>
                Assign
              </button>
            </div>
          </details>
        ) : null}
        {canDelete ? (
          <button type="submit" form={FORM} name="op" value="delete" aria-label="Delete selected milestones" className={listToolButton}>
            Delete
          </button>
        ) : null}
        {access.milestones.add ? (
          // Quick add: a title only (someone who sees only their own milestones owns what they add).
          <ActionForm action={milestoneAction.bind(null, projectId)} submitLabel="Add" className="flex items-center gap-2">
            {access.limit === "milestones" ? <input type="hidden" name="ownerId" value={userId} /> : null}
            <Input name="title" placeholder="Quick add: milestone title" aria-label="Quick add a milestone" className="h-[1.7333rem] w-56" />
          </ActionForm>
        ) : null}
      </div>

      {bulk ? <BulkForm id={FORM} action={bulkMilestoneAction.bind(null, projectId)} confirm={{ delete: TRASH_QUESTION }} /> : null}

      {table ? (
        <Table flush head={[bulk ? <SelectAll key="s" name="ids" form={FORM} label="Select all milestones" /> : "", "Title", "Status", "Priority", "Owned by", "Schedule end", "Tasks"]} empty="No milestones here.">
          {shown.map((m) => (
            <tr key={m.id}>
              <Td className="w-[1%]">{checkbox(m)}</Td>
              <Td className="min-w-[14rem]">
                <Link href={`/projects/${projectId}/milestones/${m.id}`} className="font-semibold text-sd-title hover:text-indigo-700">
                  {m.title}
                </Link>
              </Td>
              <Td className="whitespace-nowrap">
                <Badge color={m.status.color ?? "#64748b"}>{m.status.name}</Badge>
              </Td>
              <Td className="whitespace-nowrap">{m.priority ? <Badge color={m.priority.color} shape="square">{m.priority.name}</Badge> : "—"}</Td>
              <Td className="whitespace-nowrap">{m.owner?.name ?? "—"}</Td>
              <Td className="whitespace-nowrap text-[0.8667rem]">{endCell(m)}</Td>
              <Td className="py-2">{tasksCell(m)}</Td>
            </tr>
          ))}
        </Table>
      ) : (
        <Table flush head={[bulk ? <SelectAll key="s" name="ids" form={FORM} label="Select all milestones" /> : "", "Milestones", "Schedule end", "Tasks"]} empty="No milestones here.">
          {shown.map((m, i) => (
            <tr key={m.id}>
              <Td className="w-[1%] whitespace-nowrap">
                <div className="flex items-center gap-1">
                  {checkbox(m)}
                  {editable(m) ? (
                    <Link href={`/projects/${projectId}/milestones/${m.id}/edit`} aria-label={`Edit ${m.title}`} title="Edit" className={rowIconLink}>
                      <Settings className="h-4 w-4" aria-hidden />
                    </Link>
                  ) : null}
                  {canOrganize ? (
                    <span className="flex flex-col">
                      {i > 0 ? <ConfirmButton action={moveMilestoneAction.bind(null, projectId, m.id, "up")} label="↑" variant="ghost" ariaLabel={`Move ${m.title} up`} className="h-5! px-1!" /> : null}
                      {i < shown.length - 1 ? <ConfirmButton action={moveMilestoneAction.bind(null, projectId, m.id, "down")} label="↓" variant="ghost" ariaLabel={`Move ${m.title} down`} className="h-5! px-1!" /> : null}
                    </span>
                  ) : null}
                </div>
              </Td>
              {/* From md up, w-full with max-w-0 gives the milestone the free width and truncates its meta line. */}
              <Td className="w-full md:max-w-0">
                <RecordCell
                  reference=""
                  title={m.title}
                  href={`/projects/${projectId}/milestones/${m.id}`}
                  meta={[
                    { label: "Status", value: <Badge color={m.status.color ?? "#64748b"}>{m.status.name}</Badge> },
                    { label: "Priority", value: m.priority ? <Badge color={m.priority.color} shape="square">{m.priority.name}</Badge> : "-" },
                    { label: "Owned by", value: m.owner?.name ?? "-" },
                    { label: "Projected end", value: m.projectedEnd ? day(m.projectedEnd) : "-" },
                    { label: "Milestone order", value: m.sortOrder + 1 },
                  ]}
                />
              </Td>
              <Td className="w-40 whitespace-nowrap text-[0.8667rem]">{endCell(m)}</Td>
              <Td className="w-44 py-2">{tasksCell(m)}</Td>
            </tr>
          ))}
        </Table>
      )}
    </div>
  );
}

/**
 * Phase 190: the Trashed milestones view, as the reference has it: the milestones in the project's
 * trash, newest first, narrowed by when they went; Restore brings them back with their tasks and
 * Delete removes them for good. Their pages are gone while they are in the trash, so they are not links.
 */
function TrashedView({ projectId, trash, views }: { projectId: string; trash: MilestoneTrash; views: ReactNode }) {
  const periodHref = (p: TrashPeriod) => `/projects/${projectId}?tab=milestones&mview=trash${p === "all" ? "" : `&mtrash=${p}`}`;
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">{views}</div>
      <div className="flex flex-wrap items-center gap-2">
        <button type="submit" form={TRASH_FORM} name="op" value="restore" aria-label="Restore selected milestones" className={listToolButton}>
          Restore
        </button>
        <button type="submit" form={TRASH_FORM} name="op" value="purge" aria-label="Delete selected milestones for good" className={listToolButton}>
          Delete
        </button>
        <nav aria-label="Deleted in" className="flex flex-wrap items-center gap-1 text-[0.8125rem]">
          <span className="text-sd-muted">Deleted:</span>
          {(Object.keys(TRASH_PERIODS) as TrashPeriod[]).map((p) => (
            <Link key={p} href={periodHref(p)} aria-current={p === trash.period ? "page" : undefined} className={pill(p === trash.period)}>
              {TRASH_PERIODS[p]}
            </Link>
          ))}
        </nav>
      </div>
      <p className="text-[0.8125rem] text-sd-muted">Milestones in the trash will be deleted automatically after {MILESTONE_TRASH_DAYS} days.</p>
      <BulkForm
        id={TRASH_FORM}
        action={trashedMilestoneAction.bind(null, projectId)}
        confirm={{ purge: "Delete the selected milestones for good, with their tasks, comments and files? Time logged on their tasks stays on the project. This cannot be undone." }}
      />
      <Table flush head={[<SelectAll key="s" name="ids" form={TRASH_FORM} label="Select all trashed milestones" />, "Milestones", "Owned by", "Tasks", "Deleted time"]} empty="No milestones in the trash.">
        {trash.rows.map((m) => (
          <tr key={m.id}>
            <Td className="w-[1%]">
              <input type="checkbox" form={TRASH_FORM} name="ids" value={m.id} aria-label={`Select ${m.title}`} className="h-4 w-4 accent-indigo-600" />
            </Td>
            <Td className="w-full font-semibold text-sd-title">{m.title}</Td>
            <Td className="whitespace-nowrap">{m.owner ?? "—"}</Td>
            <Td className="tabular-nums">{m.tasks}</Td>
            <Td className="whitespace-nowrap text-[0.8667rem]">{formatDateTime(m.deletedAt)}</Td>
          </tr>
        ))}
      </Table>
    </div>
  );
}
