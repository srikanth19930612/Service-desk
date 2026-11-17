// The project list's views and sortable columns (the reference's views, Phase 175). Pure, like the
// change, release and problem lists'. Project statuses are a Setup list: the views by one status
// go by the built-in status's system key (Open, On hold, Closed, Canceled), and Pending and
// Completed go by the status type, so a status added in Setup shows in All, Pending or Completed.
import type { Prisma } from "@/generated/prisma/client";
import type { SortColumn } from "@/lib/list-table";

/**
 * The views, in the order the selector lists them (the reference's, then ours). open, mine,
 * closed and all are older than Phase 175: open and closed were the Pending and Completed status
 * types, and are now the Open and Closed statuses, as the reference has them.
 */
export const PROJECT_VIEWS = {
  all: "All projects",
  canceled: "Canceled projects",
  closed: "Closed projects",
  completed: "Completed projects",
  onHold: "On hold projects",
  open: "Open projects",
  pending: "Pending projects",
  mine: "My projects",
  trash: "Trash",
} as const;
export type ProjectView = keyof typeof PROJECT_VIEWS;
export const isProjectView = (v: unknown): v is ProjectView => typeof v === "string" && Object.hasOwn(PROJECT_VIEWS, v);
/** With no view in the address: the projects still going, as the list always opened. */
export const DEFAULT_PROJECT_VIEW: ProjectView = "pending";

const bySystemKey = (systemKey: string): Prisma.ProjectWhereInput => ({ status: { systemKey } });

/** The filter for a view. "My" is the project manager or a member. Trash is the page's own (deleted projects). */
export function projectViewWhere(view: ProjectView, ctx: { userId: string }): Prisma.ProjectWhereInput {
  switch (view) {
    case "open":
      return bySystemKey("open");
    case "onHold":
      return bySystemKey("on_hold");
    case "closed":
      return bySystemKey("closed");
    case "canceled":
      return bySystemKey("canceled");
    case "pending":
      return { status: { statusType: "PENDING" } };
    case "completed":
      return { status: { statusType: "COMPLETED" } };
    case "mine":
      return { OR: [{ ownerId: ctx.userId }, { members: { some: { userId: ctx.userId, isActive: true } } }] };
    case "all":
    case "trash":
      return {};
  }
}

/** The order before anyone picks a column: the soonest schedule end first, then the newest, as the list always was. */
export const projectViewOrder = (): Prisma.ProjectOrderByWithRelationInput[] => [{ endDate: { sort: "asc", nulls: "last" } }, { createdAt: "desc" }, { id: "asc" }];

/**
 * Columns the list can be sorted by (Table settings). Phase 211: the reference's others after the
 * first twelve (Updated time stays, though the reference lacks it). Status goes by name in the
 * database; the rest are worked out per project (sort.ts, PROJECT_COMPUTED_SORTS), so that projects
 * without a value come last whichever way, and % completed, actual hours and actual cost are the
 * figures the project's page shows.
 */
export const PROJECT_SORTS = {
  number: { label: "Project ID", field: "number" },
  title: { label: "Title", field: "title" },
  code: { label: "Project code", field: "code", nullable: true },
  scheduleStart: { label: "Schedule start", field: "startDate", nullable: true },
  scheduleEnd: { label: "Schedule end", field: "endDate", nullable: true },
  actualStart: { label: "Actual start", field: "actualStart", nullable: true },
  actualEnd: { label: "Actual end", field: "actualEnd", nullable: true },
  projectedEnd: { label: "Projected end", field: "projectedEnd", nullable: true },
  estimatedHours: { label: "Estimated hours", field: "estimatedHours", nullable: true },
  estimatedCost: { label: "Estimated cost", field: "estimatedCost", nullable: true },
  created: { label: "Created time", field: "createdAt" },
  updated: { label: "Updated time", field: "updatedAt" },
  status: { label: "Status", field: "status.name" },
  percent: { label: "% completed", field: "percent" },
  actualCost: { label: "Actual cost", field: "actualCost" },
  actualHours: { label: "Actual hours", field: "actualHours" },
  createdBy: { label: "Created by", field: "createdBy" },
  department: { label: "Department", field: "department" },
  owner: { label: "Project manager", field: "owner" },
  priority: { label: "Priority", field: "priority" },
  requester: { label: "Project requester", field: "requester" },
  site: { label: "Site", field: "site" },
  template: { label: "Project template", field: "template" },
  type: { label: "Project type", field: "type" },
} satisfies Record<string, SortColumn>;
