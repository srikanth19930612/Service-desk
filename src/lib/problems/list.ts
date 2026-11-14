// The problem list's views and sortable columns (the reference's views, Phase 174). Pure, like
// the change and release lists'. The reference groups problem statuses by type: Open (Open, In
// progress), Pending (Pending) and Completed (Resolved, Closed, Cancelled); its Closed views are
// the Closed status alone.
import type { Prisma } from "@/generated/prisma/client";
import type { SortColumn } from "@/lib/list-table";
import type { ProblemStatusKey } from "./labels";

export const OPEN_STATUSES = ["OPEN", "IN_PROGRESS"] as const satisfies readonly ProblemStatusKey[];
export const PENDING_STATUSES = ["PENDING"] as const satisfies readonly ProblemStatusKey[];
export const COMPLETED_STATUSES = ["RESOLVED", "CLOSED", "CANCELLED"] as const satisfies readonly ProblemStatusKey[];

/**
 * The views, in the order the selector lists them. open, mine, unassigned, known, closed, all and
 * trash are older than Phase 174 (mine was "Assigned to me"); Known errors is ours.
 */
export const PROBLEM_VIEWS = {
  open: "Open problems",
  pending: "Pending problems",
  mine: "My open problems",
  myPending: "My pending problems",
  unassigned: "Unassigned problems",
  known: "Known errors",
  completed: "Completed problems",
  closed: "Closed problems",
  allMine: "All my problems",
  myCompleted: "My completed problems",
  myClosed: "My closed problems",
  all: "All problems",
  trash: "Trash",
} as const;
export type ProblemView = keyof typeof PROBLEM_VIEWS;
export const isProblemView = (v: unknown): v is ProblemView => typeof v === "string" && Object.hasOwn(PROBLEM_VIEWS, v);

const OPEN: Prisma.ProblemWhereInput = { status: { in: [...OPEN_STATUSES] } };
const PENDING: Prisma.ProblemWhereInput = { status: { in: [...PENDING_STATUSES] } };
const COMPLETED: Prisma.ProblemWhereInput = { status: { in: [...COMPLETED_STATUSES] } };
const CLOSED: Prisma.ProblemWhereInput = { status: "CLOSED" };
/** Not completed: open or pending. */
const ACTIVE: Prisma.ProblemWhereInput = { status: { notIn: [...COMPLETED_STATUSES] } };

/** The filter for a view. "My" is the problem's technician. Trash is the page's own (deleted problems). */
export function problemViewWhere(view: ProblemView, ctx: { userId: string }): Prisma.ProblemWhereInput {
  const mine: Prisma.ProblemWhereInput = { technicianId: ctx.userId };
  switch (view) {
    case "open":
      return OPEN;
    case "pending":
      return PENDING;
    case "mine":
      return { AND: [mine, OPEN] };
    case "myPending":
      return { AND: [mine, PENDING] };
    case "unassigned":
      // Our reading: nobody works on it yet and it is not completed.
      return { AND: [ACTIVE, { technicianId: null }] };
    case "known":
      return { knownError: true };
    case "completed":
      return COMPLETED;
    case "closed":
      return CLOSED;
    case "allMine":
      return mine;
    case "myCompleted":
      return { AND: [mine, COMPLETED] };
    case "myClosed":
      return { AND: [mine, CLOSED] };
    case "all":
    case "trash":
      return {};
  }
}

/** The order before anyone picks a column: newest first, as the list always was. */
export const problemViewOrder = (): Prisma.ProblemOrderByWithRelationInput[] => [{ createdAt: "desc" }, { number: "desc" }];

/** Columns the list can be sorted by (Table settings). */
export const PROBLEM_SORTS = {
  number: { label: "Problem ID", field: "number" },
  title: { label: "Title", field: "title" },
  created: { label: "Created date", field: "createdAt" },
  updated: { label: "Updated date", field: "updatedAt" },
  due: { label: "Due by date", field: "dueAt", nullable: true },
  resolved: { label: "Resolved date", field: "resolvedAt", nullable: true },
  closed: { label: "Closed date", field: "closedAt", nullable: true },
} satisfies Record<string, SortColumn>;
