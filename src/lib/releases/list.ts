// The release list's views and sortable columns. Pure, like the change list's.
import type { Prisma } from "@/generated/prisma/client";
import type { SortColumn } from "@/lib/list-table";

/**
 * The views, in the order the selector lists them; open, mine, closed, all and trash are older
 * than Phase 172. The reference also has Deployed and Failed releases, which need close
 * statuses we do not have.
 */
export const RELEASE_VIEWS = {
  open: "Open releases",
  mine: "My open releases",
  allMine: "All my releases",
  unassigned: "Unassigned releases",
  scheduled: "Scheduled releases",
  unscheduled: "Unscheduled releases",
  cancelled: "Cancelled releases",
  closed: "Closed releases",
  all: "All releases",
  trash: "Trash",
} as const;
export type ReleaseView = keyof typeof RELEASE_VIEWS;
export const isReleaseView = (v: unknown): v is ReleaseView => typeof v === "string" && Object.hasOwn(RELEASE_VIEWS, v);

/** Releases the person works on: as manager, engineer, development head, QA manager, UAT owner or reviewer. */
export const myReleases = (userId: string): Prisma.ReleaseWhereInput => ({
  OR: [{ managerId: userId }, { engineerId: userId }, { devHeadId: userId }, { qaManagerId: userId }, { uatOwnerId: userId }, { reviewerId: userId }],
});

const OPEN: Prisma.ReleaseWhereInput = { completedAt: null };

/** The filter for a view. Trash is the page's own (deleted releases), so it adds nothing here. */
export function releaseViewWhere(view: ReleaseView, ctx: { userId: string }): Prisma.ReleaseWhereInput {
  switch (view) {
    case "open":
      return OPEN;
    case "mine":
      return { AND: [OPEN, myReleases(ctx.userId)] };
    case "allMine":
      return myReleases(ctx.userId);
    case "unassigned":
      // Our reading: no release engineer, the role that does the work.
      return { AND: [OPEN, { engineerId: null }] };
    case "scheduled":
      return { AND: [OPEN, { scheduledStart: { not: null } }] };
    case "unscheduled":
      return { AND: [OPEN, { scheduledStart: null }] };
    case "cancelled":
      return { status: { systemKey: "closure.cancelled" } };
    case "closed":
      return { completedAt: { not: null } };
    case "all":
    case "trash":
      return {};
  }
}

export const releaseViewOrder = (view: ReleaseView): Prisma.ReleaseOrderByWithRelationInput[] =>
  view === "scheduled" ? [{ scheduledStart: { sort: "asc", nulls: "last" } }, { number: "desc" }] : [{ createdAt: "desc" }, { number: "desc" }];

/**
 * Columns the list can be sorted by (Table settings). Phase 209: the reference's others that have a
 * field here, after the first seven (it also offers Workflow and Scope, which releases do not have
 * here). Status (every release has one) goes by name in the database; the rest are worked out per
 * release (sort.ts, RELEASE_COMPUTED_SORTS), so that releases without a value come last whichever way.
 */
export const RELEASE_SORTS = {
  number: { label: "Release ID", field: "number" },
  title: { label: "Title", field: "title" },
  created: { label: "Created time", field: "createdAt" },
  updated: { label: "Last updated time", field: "updatedAt" },
  scheduledStart: { label: "Scheduled start", field: "scheduledStart", nullable: true },
  scheduledEnd: { label: "Scheduled end", field: "scheduledEnd", nullable: true },
  completed: { label: "Completed time", field: "completedAt", nullable: true },
  category: { label: "Category", field: "category" },
  closureCode: { label: "Closure code", field: "closureCode" },
  group: { label: "Group", field: "group" },
  impact: { label: "Impact", field: "impact" },
  item: { label: "Item", field: "item" },
  priority: { label: "Priority", field: "priority" },
  reason: { label: "Reason for change", field: "reason" },
  engineer: { label: "Release engineer", field: "engineer" },
  manager: { label: "Release manager", field: "manager" },
  requester: { label: "Release requester", field: "requester" },
  risk: { label: "Risk", field: "risk" },
  site: { label: "Site", field: "site" },
  stage: { label: "Stage", field: "stage" },
  status: { label: "Status", field: "status.name" },
  subCategory: { label: "Sub category", field: "subCategory" },
  template: { label: "Template", field: "template" },
  type: { label: "Type", field: "type" },
  urgency: { label: "Urgency", field: "urgency" },
} satisfies Record<string, SortColumn>;

/** Phase 302: ?person= (Setup > Users' "Still with this person"): the release's manager or engineer, as that panel counts. */
export function releasePersonWhere(personId: string): Prisma.ReleaseWhereInput {
  return { OR: [{ managerId: personId }, { engineerId: personId }] };
}
