// The change list's views and sortable columns. Pure: the page passes who is looking, the time
// and the changes raised by maintenance, and gets back the filter for the view.
import type { Prisma } from "@/generated/prisma/client";
import type { SortColumn } from "@/lib/list-table";

/** The views, in the order the selector lists them. The first seven are older than Phase 172. */
export const CHANGE_VIEWS = {
  open: "Open changes",
  mine: "My open changes",
  allMine: "All my changes",
  assigned: "Open changes assigned to me",
  unassigned: "Unassigned changes",
  approved: "Approved open changes",
  myApproved: "My approved changes",
  myUnapproved: "My unapproved changes",
  myClosed: "My closed changes",
  cab: "Waiting for CAB",
  upcoming: "Scheduled changes",
  maintenance: "Changes from maintenance",
  closed: "Closed changes",
  all: "All changes",
  trash: "Trash",
} as const;
export type ChangeView = keyof typeof CHANGE_VIEWS;
export const isChangeView = (v: unknown): v is ChangeView => typeof v === "string" && Object.hasOwn(CHANGE_VIEWS, v);

/** Changes the person takes part in: as owner, manager, implementer, reviewer, UAT owner or requester. */
export const myChanges = (userId: string): Prisma.ChangeWhereInput => ({
  OR: [{ ownerId: userId }, { managerId: userId }, { implementerId: userId }, { reviewerId: userId }, { uatOwnerId: userId }, { requesterId: userId }],
});

/**
 * Approved (our reading of the reference's "approved" views): the CAB approved it, or an
 * approval level did; and nothing is against it: no rejection by the CAB or a level, and no
 * level waiting now. Levels of later stages wait inactive and do not count.
 */
export const APPROVED_CHANGE: Prisma.ChangeWhereInput = {
  AND: [
    { OR: [{ cabStatus: "APPROVED" }, { approvalLevels: { some: { status: "APPROVED" } } }] },
    { NOT: { cabStatus: "REJECTED" } },
    { approvalLevels: { none: { status: "REJECTED" } } },
    { approvalLevels: { none: { isActive: true, status: "PENDING" } } },
  ],
};

const OPEN: Prisma.ChangeWhereInput = { completedAt: null };

/** The filter for a view. Trash is the page's own (deleted changes), so it adds nothing here. */
export function changeViewWhere(view: ChangeView, ctx: { userId: string; now: Date; maintenanceIds: string[] }): Prisma.ChangeWhereInput {
  const mine = myChanges(ctx.userId);
  switch (view) {
    case "open":
      return OPEN;
    case "mine":
      return { AND: [mine, OPEN] };
    case "allMine":
      return mine;
    case "assigned":
      return { AND: [OPEN, { ownerId: ctx.userId }] };
    case "unassigned":
      return { AND: [OPEN, { ownerId: null }] };
    case "approved":
      return { AND: [OPEN, APPROVED_CHANGE] };
    case "myApproved":
      return { AND: [mine, APPROVED_CHANGE] };
    case "myUnapproved":
      return { AND: [mine, OPEN, { NOT: APPROVED_CHANGE }] };
    case "myClosed":
      return { AND: [mine, { completedAt: { not: null } }] };
    case "cab":
      return { cabStatus: "PENDING", completedAt: null };
    case "upcoming":
      return { completedAt: null, scheduledEnd: { gte: ctx.now } };
    case "maintenance":
      return { id: { in: ctx.maintenanceIds } };
    case "closed":
      return { completedAt: { not: null } };
    case "all":
    case "trash":
      return {};
  }
}

/** The order a view has before anyone picks a column: scheduled changes soonest first, the rest newest first. */
export const changeViewOrder = (view: ChangeView): Prisma.ChangeOrderByWithRelationInput[] =>
  view === "upcoming" ? [{ scheduledStart: { sort: "asc", nulls: "last" } }, { number: "desc" }] : [{ createdAt: "desc" }, { number: "desc" }];

/** Columns the list can be sorted by (Table settings). */
export const CHANGE_SORTS = {
  number: { label: "Change ID", field: "number" },
  title: { label: "Title", field: "title" },
  created: { label: "Created time", field: "createdAt" },
  updated: { label: "Last updated time", field: "updatedAt" },
  scheduledStart: { label: "Scheduled start", field: "scheduledStart", nullable: true },
  scheduledEnd: { label: "Scheduled end", field: "scheduledEnd", nullable: true },
  completed: { label: "Completed time", field: "completedAt", nullable: true },
} satisfies Record<string, SortColumn>;
