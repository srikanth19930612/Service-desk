// Requester portal helpers: who the requester is, which templates they may use,
// and which of their requests they may see.
import type { Prisma } from "@/generated/prisma/client";
import { db } from "@/lib/db";
import { approvalScopeFor } from "@/lib/delegation";
import { VIEW_SCOPE_SELECT, widerRequests, type ScopeArea, type WiderScope } from "@/lib/portal-view-scope";
import { isVisibleTo, parseVisibility } from "@/lib/requests/catalog";
import { getSetting } from "@/lib/settings";
import { isPortalVisible } from "@/lib/solutions/service";

/** "Label | URL" lines from the portal settings; only web links and same-site paths are kept. */
export function parseLinks(text: string): { label: string; href: string }[] {
  return text
    .split(/\r?\n/)
    .map((line) => line.split("|"))
    .filter((parts) => parts.length >= 2)
    .map(([label, ...rest]) => ({ label: label.trim().slice(0, 60), href: rest.join("|").trim() }))
    .filter((l) => l.label && /^(https?:\/\/|\/(?!\/))/.test(l.href))
    .slice(0, 10);
}

export async function loadPortalProfile(userId: string) {
  const user = await db.user.findUniqueOrThrow({
    where: { id: userId },
    select: { id: true, name: true, email: true, siteId: true, departmentId: true, customerId: true, site: { select: { customerId: true } }, reportingToId: true, userGroups: { select: { groupId: true } } },
  });
  return { ...user, userGroupIds: user.userGroups.map((g) => g.groupId) };
}
export type PortalProfile = Awaited<ReturnType<typeof loadPortalProfile>>;

/**
 * Whether a requester may read an article and download its files: the knowledge base is open to
 * the portal, and the article is published, public, current and meant for one of their groups.
 * The article page, its vote and the attachment route all ask this.
 */
export async function requesterMaySeeSolution(userId: string, solution: Parameters<typeof isPortalVisible>[0]) {
  if (!(await getSetting("solutions")).portalSearch) return false;
  return isPortalVisible(solution, (await loadPortalProfile(userId)).userGroupIds);
}

/** Active templates offered in the portal that this requester may use. */
export async function visibleTemplates(profile: PortalProfile) {
  const { hideDefaultTemplate } = await getSetting("portal");
  const templates = await db.requestTemplate.findMany({
    where: { isActive: true, showToRequester: true, ...(hideDefaultTemplate ? { isDefault: false } : {}) },
    orderBy: [{ kind: "asc" }, { name: "asc" }],
    include: { serviceCategory: true },
  });
  return templates.filter((t) => isVisibleTo(parseVisibility(t.visibility), profile));
}

/** Phase 354: how many templates the home's Frequently used templates widget lists. */
export const HOME_TEMPLATES = 5;

/**
 * Phase 354, pure: the templates of `visible` that were used, most used first, a tie broken by the
 * most recent use (then by name, so the order never depends on the database's). A use of a template
 * that is not in `visible` is dropped: the widget offers only what the Catalog offers.
 */
export function rankFrequent<T extends { id: string; name: string }>(
  visible: readonly T[],
  used: readonly { templateId: string | null; count: number; lastAt: Date | null }[],
  take = HOME_TEMPLATES,
): { template: T; count: number; lastUsedAt: Date }[] {
  const byId = new Map(visible.map((t) => [t.id, t]));
  return used
    .flatMap((u) => {
      const template = u.templateId ? byId.get(u.templateId) : undefined;
      return template && u.count > 0 && u.lastAt ? [{ template, count: u.count, lastUsedAt: u.lastAt }] : [];
    })
    .sort((a, b) => b.count - a.count || b.lastUsedAt.getTime() - a.lastUsedAt.getTime() || a.template.name.localeCompare(b.template.name))
    .slice(0, take);
}

/**
 * Phase 354: the templates this person raises most, for the home's widget. `visible` is what
 * visibleTemplates gives for the person (the Catalog's own list), so a template the Catalog hides
 * is never offered here, however often it was used. Counted are the requests the person is the
 * requester of, outside the trash, in one grouped query (one row per template they ever used).
 */
export async function frequentTemplates<T extends { id: string; name: string }>(userId: string, visible: readonly T[], take = HOME_TEMPLATES) {
  if (!visible.length) return [];
  const used = await db.request.groupBy({
    by: ["templateId"],
    where: { requesterId: userId, isDeleted: false, templateId: { not: null } },
    _count: { _all: true },
    _max: { createdAt: true },
  });
  return rankFrequent(
    visible,
    used.map((u) => ({ templateId: u.templateId, count: u._count._all, lastAt: u._max.createdAt })),
    take,
  );
}

/**
 * A requester's own requests: raised by them or for them. Replying, closing and cancelling
 * are limited to these.
 */
export function portalRequestWhere(userId: string): Prisma.RequestWhereInput {
  return { isDeleted: false, OR: [{ requesterId: userId }, { createdById: userId }] };
}

/** The template behind "Report an issue": the default incident template, else the first incident one. */
export function incidentTemplate<T extends { kind: string; isDefault: boolean }>(templates: T[]): T | null {
  return templates.find((t) => t.kind === "INCIDENT" && t.isDefault) ?? templates.find((t) => t.kind === "INCIDENT") ?? null;
}

/**
 * The home page's summary of the requester's own requests: each cell narrows one tab of the
 * requests list. The seed gives Resolved the Completed type, so "To confirm" sits under the
 * closed tab and "Completed" leaves it out; those two never overlap. "Awaiting update" can
 * overlap Pending and On hold.
 */
export const SUMMARY_FILTERS = {
  pending: { tab: "open", label: "Pending", where: { status: { stopTimer: false } } },
  on_hold: { tab: "open", label: "On hold", where: { status: { stopTimer: true } } },
  awaiting: { tab: "open", label: "Awaiting update", where: { awaitingSince: { not: null } } },
  // Prisma's `not` drops rows whose key is NULL, so statuses without a key are named as well.
  done: { tab: "closed", label: "Completed", where: { status: { OR: [{ systemKey: null }, { systemKey: { not: "resolved" } }] } } },
  confirm: { tab: "closed", label: "To confirm", where: { status: { systemKey: "resolved" } } },
} satisfies Record<string, { tab: "open" | "closed"; label: string; where: Prisma.RequestWhereInput }>;

export type SummaryFilter = keyof typeof SUMMARY_FILTERS;

/** A summary filter from a query string value, or null when it is not one. */
export function parseSummaryFilter(v: unknown): SummaryFilter | null {
  return typeof v === "string" && Object.prototype.hasOwnProperty.call(SUMMARY_FILTERS, v) ? (v as SummaryFilter) : null;
}

/**
 * One tab of the requester's own requests, narrowed by a summary filter when it belongs to
 * that tab. The home counts and the requests list both use it, so a cell's number is its
 * list's total.
 */
export function ownTabWhere(userId: string, tab: "open" | "closed", filter?: SummaryFilter | null): Prisma.RequestWhereInput {
  return {
    AND: [
      portalRequestWhere(userId),
      { status: { statusType: tab === "open" ? "IN_PROGRESS" : "COMPLETED" } },
      ...(filter && SUMMARY_FILTERS[filter].tab === tab ? [SUMMARY_FILTERS[filter].where] : []),
    ],
  };
}

/**
 * Requests a requester may read: their own, plus their colleagues' as far as their scope goes
 * (Phase 357: the person's own setting, else the portal setting for their department's requests;
 * see widerRequests). The portal list, its custom views, search, the detail page and attachment
 * downloads all use this, so they always agree. Nothing in the trash, whatever the scope.
 */
export async function portalVisibleWhere(userId: string): Promise<Prisma.RequestWhereInput> {
  const [portal, user] = await Promise.all([
    getSetting("portal"),
    db.user.findUnique({ where: { id: userId }, select: { ...VIEW_SCOPE_SELECT, seesReporteeRequests: true, directReports: { select: { id: true } } } }),
  ]);
  // Requests shared with the person are readable too (acting on them stays with the requester).
  // So is a request the person was named to fill in details for (its editor).
  const readable: Prisma.RequestWhereInput[] = [{ requesterId: userId }, { createdById: userId }, { shares: { some: { userId } } }, { editorId: userId }];
  // Phase 339: a person asked to approve the request (or handed that approval) reads it too, as
  // the reference's "View details" on a pending approval does. Acting on it stays with the requester.
  readable.push(await approverOfWhere(userId));
  // A manager allowed to see their direct reports' requests reads those as well.
  if (user?.seesReporteeRequests && user.directReports.length) readable.push({ requesterId: { in: user.directReports.map((r) => r.id) } });
  const wider = user ? widerRequests(user, portal.showDepartmentRequests) : null;
  if (wider) readable.push(wider.where);
  return { isDeleted: false, OR: readable };
}

/**
 * Phase 339: requests with an approval of the person's: their own or one handed to them (decided
 * or not), or one their Approvals page lists now (approvals of the people they cover, by My account
 * delegation, leave or an org role), so every card's link opens.
 */
export async function approverOfWhere(userId: string): Promise<Prisma.RequestWhereInput> {
  const scope = await approvalScopeFor(db, userId);
  return { approvalStages: { some: { approvals: { some: { OR: [{ approverId: userId }, { delegatedToId: userId }, scope] } } } } };
}

/**
 * Phase 339: the requests of the people who report to a manager allowed to see them (the
 * "My team's requests" view), or null when the person may not or has no direct reports.
 */
export async function reporteeOnlyWhere(userId: string): Promise<Prisma.RequestWhereInput | null> {
  const user = await db.user.findUnique({ where: { id: userId }, select: { seesReporteeRequests: true, directReports: { select: { id: true } } } });
  if (!user?.seesReporteeRequests || !user.directReports.length) return null;
  return { isDeleted: false, requesterId: { in: user.directReports.map((r) => r.id) } };
}

export type ReadReason = "editor" | "approver" | "shared" | "reportee" | WiderScope;

/**
 * Why someone who is neither the requester nor who raised it can read a request, for the note on
 * its page (Phase 339; before, every such note said "your department"). Pure; the first that holds.
 * The last is the person's scope (Phase 357): their department, their department at their site,
 * their site, or their customer.
 */
export function readReason(
  r: { editorId: string | null; approver: boolean; sharedWith: string[]; reporteeOf: string | null },
  userId: string,
  scope: WiderScope = "department",
): ReadReason {
  if (r.editorId === userId) return "editor";
  if (r.approver) return "approver";
  if (r.sharedWith.includes(userId)) return "shared";
  if (r.reporteeOf === userId) return "reportee";
  return scope;
}

/**
 * The colleagues' requests a person's scope lets them read, without their own: the request list's
 * department or site view. Null when their scope adds none (see widerRequests). `scope` names the
 * view, so a person with the site scope never reads "department" (Phase 357; before, the
 * department's requests under the portal setting only).
 */
export async function colleagueRequests(
  userId: string,
): Promise<{ scope: WiderScope; where: Prisma.RequestWhereInput; area: ScopeArea } | null> {
  const [portal, user] = await Promise.all([getSetting("portal"), db.user.findUnique({ where: { id: userId }, select: VIEW_SCOPE_SELECT })]);
  const wider = user ? widerRequests(user, portal.showDepartmentRequests) : null;
  if (!wider) return null;
  // Phase 376: `area` is the department, site or customer compared, for the dashboard's own SQL.
  return { scope: wider.scope, where: { isDeleted: false, ...wider.where, NOT: { OR: [{ requesterId: userId }, { createdById: userId }] } }, area: wider.where };
}

/** Conversation entries a requester may see (no internal notes). */
export const PUBLIC_COMMENTS: Prisma.RequestCommentWhereInput = {
  OR: [{ kind: { in: ["REPLY", "REQUESTER_MESSAGE"] } }, { kind: "NOTE", isPublic: true }],
};

/** Phase 509: a request's files a requester sees: its own (not the RCA report, Phase 450) and those of the messages they can read. */
export const PUBLIC_FILES = { slot: null, OR: [{ commentId: null }, { comment: PUBLIC_COMMENTS }] } satisfies Prisma.AttachmentWhereInput;

/** Requester-friendly status wording (kept in portal-history, which the request's save also reads). */
export { portalStatus } from "./portal-history";

/** Who a requester may involve: requesters or users, in their department, site or everywhere (Phase 254). */
export { editorCandidatesWhere, peopleInScope } from "./portal-scope";

/** Whether requesters may edit the subject and description of this kind of request. Pure. */
export const mayEditOwn = (setting: "none" | "incident" | "service" | "both", kind: "INCIDENT" | "SERVICE_REQUEST") =>
  setting === "both" || (setting === "incident" && kind === "INCIDENT") || (setting === "service" && kind === "SERVICE_REQUEST");
