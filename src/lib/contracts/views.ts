// The reference's contract views, each a database filter so the list pages and counts them.
// Read from the reference's own sample contracts on 4 November 2026: All Contracts leaves out the
// contracts since renewed; Open holds the active ones only (not yet-to-be-active or drafts);
// Expired the ended ones (not canceled); the "expired in" and "expiring in" views are fixed windows.
import type { Prisma } from "@/generated/prisma/client";

export const CONTRACT_VIEWS = {
  all: "All Contracts",
  open: "Open Contracts",
  expired: "Expired Contracts",
  with_renewed: "All Contracts (Including Renewed)",
  expired_7: "Contracts expired in the last 7 days",
  expiring_7: "Contracts expiring in next 7 days",
  expiring_30: "Contracts expiring in next 30 days",
  upcoming: "Yet To Be Active Contracts",
  draft: "Draft Contracts",
  canceled: "Canceled Contracts",
} as const;
export type ContractView = keyof typeof CONTRACT_VIEWS | "trash";
/** Earlier names of the views, still accepted in links. */
const ALIASES: Record<string, ContractView> = { current: "open", ending: "expiring_30", ended: "expired" };
export const contractViewOf = (v: unknown): ContractView =>
  typeof v !== "string" ? "all" : v === "trash" || v in CONTRACT_VIEWS ? (v as ContractView) : (ALIASES[v] ?? "all");

const DAY = 86_400_000;

/**
 * The view as a filter. An end date is a day: a contract has ended once the whole day is past,
 * as contractState reads it.
 */
export function contractViewWhere(view: Exclude<ContractView, "trash">, now: Date): Prisma.ContractWhereInput {
  const live = { isDraft: false, canceledAt: null };
  const started = { startDate: { lte: now } };
  const ended = { endDate: { lte: new Date(now.getTime() - DAY) } };
  const running = { OR: [{ endDate: null }, { endDate: { gt: new Date(now.getTime() - DAY) } }] };
  switch (view) {
    case "all":
      return { renewedBy: null };
    case "with_renewed":
      return {};
    case "open":
      return { AND: [live, started, running] };
    case "expired":
      return { AND: [live, ended] };
    case "expired_7":
      return { AND: [live, ended, { endDate: { gt: new Date(now.getTime() - 8 * DAY) } }] };
    case "expiring_7":
    case "expiring_30":
      return { AND: [live, started, { endDate: { gt: new Date(now.getTime() - DAY), lte: new Date(now.getTime() + (view === "expiring_7" ? 7 : 30) * DAY) } }] };
    case "upcoming":
      return { AND: [live, { startDate: { gt: now } }] };
    case "draft":
      return { isDraft: true };
    case "canceled":
      return { isDraft: false, canceledAt: { not: null } };
  }
}
