// Phase 236: the reference's "View Requests by <requester>" dialog on a request's page: the
// requester's requests in one of its views, a page at a time. Pure; the data is in
// requester-requests-data.ts.
import type { Prisma } from "@/generated/prisma/client";

/** The dialog's views, in the reference's order. */
export const REQUESTER_VIEWS = {
  all: "All requests",
  pending: "Pending requests",
  on_hold: "Requests on hold",
  completed: "Completed requests",
  open: "Open requests",
  closed: "Closed requests",
} as const;
export type RequesterView = keyof typeof REQUESTER_VIEWS;
export const requesterViewOf = (v: unknown): RequesterView => (typeof v === "string" && Object.hasOwn(REQUESTER_VIEWS, v) ? (v as RequesterView) : "all");

/** Rows on one page of the dialog. */
export const REQUESTER_PAGE_SIZE = 10;

/**
 * A view's filter: pending is every request not completed (the request list's "Open requests"),
 * on hold those whose status stops the clock, completed the completed ones; open and closed the
 * requests in the Open and Closed statuses themselves.
 */
export function requesterViewWhere(view: RequesterView): Prisma.RequestWhereInput {
  switch (view) {
    case "pending":
      return { status: { statusType: "IN_PROGRESS" } };
    case "on_hold":
      return { status: { statusType: "IN_PROGRESS", stopTimer: true } };
    case "completed":
      return { status: { statusType: "COMPLETED" } };
    case "open":
      return { status: { systemKey: "open" } };
    case "closed":
      return { status: { systemKey: "closed" } };
    default:
      return {};
  }
}

/** The page asked for, kept between 1 and the last page. */
export function requesterPage(raw: unknown, total: number): number {
  const n = typeof raw === "string" && /^\d{1,5}$/.test(raw) ? Number(raw) : 1;
  return Math.min(Math.max(1, n), Math.max(1, Math.ceil(total / REQUESTER_PAGE_SIZE)));
}

/** "1 - 10 of 23", as the list's paging reads. */
export function requesterRange(page: number, total: number): string {
  if (total === 0) return "0 - 0 of 0";
  const from = (page - 1) * REQUESTER_PAGE_SIZE + 1;
  return `${from} - ${Math.min(total, page * REQUESTER_PAGE_SIZE)} of ${total}`;
}

/** One row of the dialog, as shown. */
export type RequesterRequestRow = { number: number; ref: string; subject: string; requester: string; technician: string | null; dueBy: string | null; status: string; created: string };
