// Phase 364: changes in the self-service portal. A person whose roles grant changes.create (for a
// requester: the "Change requester" role, ticked on their own form in Setup > Users) raises a change
// on a short form, and everyone follows the changes they are the requester of: a list, and a
// read-only page each. Reading follows authorship, not the right: someone who lost the right still
// sees the changes they raised. Nothing here opens the console: its layout turns every
// non-technician away, and its change actions refuse them (app/(console)/changes/actions.ts).
// Server only.
import type { Prisma } from "@/generated/prisma/client";
import type { CurrentUser } from "@/lib/auth/user-context";
import { ChangeError, createChange } from "@/lib/changes/service";
import { db } from "@/lib/db";
import { fromLocalInput } from "@/lib/local-time";
import { CHANGE_REQUESTER_ROLE, scopeFor, SYSTEM_ROLES } from "@/lib/permissions";
import { zoneOf } from "@/lib/time";

type Tx = Prisma.TransactionClient;

/** The fields of the portal's form, as its action reads them. */
export const RAISE_FIELDS = ["title", "description", "changeTypeId", "reasonId", "scheduledStart", "scheduledEnd"] as const;
export type RaiseField = (typeof RAISE_FIELDS)[number];
export type RaiseInput = Partial<Record<RaiseField, string>>;

export const NO_RIGHT = "You cannot raise changes.";

/** May this person raise a change in the portal? A role of theirs grants changes.create. */
export const mayRaiseChanges = (user: Pick<CurrentUser, "grants">) => scopeFor(user.grants, "changes", "create") !== null;

/** The changes a person follows in the portal: the ones they are the requester of, not in the trash. */
export const myChangesWhere = (userId: string): Prisma.ChangeWhereInput => ({ requesterId: userId, isDeleted: false });

export async function hasRaisedChange(userId: string) {
  return Boolean(await db.change.findFirst({ where: myChangesWhere(userId), select: { id: true } }));
}

/**
 * Does the portal show this person the Changes tab? Ticked in Setup > Portal settings, and the
 * person may raise changes or has raised one.
 */
export async function showsChangesTab(user: Pick<CurrentUser, "id" | "grants">, navTabs: readonly string[]) {
  if (!navTabs.includes("changes")) return false;
  return mayRaiseChanges(user) || (await hasRaisedChange(user.id));
}

const LIST_SELECT = {
  id: true,
  number: true,
  title: true,
  stage: true,
  createdAt: true,
  changeType: { select: { name: true, color: true } },
  status: { select: { name: true, color: true } },
} satisfies Prisma.ChangeSelect;
export type MyChangeRow = Prisma.ChangeGetPayload<{ select: typeof LIST_SELECT }>;

/** One page of the person's changes, newest first, with how many there are in all. */
export async function myChanges(userId: string, page: { skip: number; take: number }): Promise<{ rows: MyChangeRow[]; total: number }> {
  const where = myChangesWhere(userId);
  const [rows, total] = await Promise.all([
    db.change.findMany({ where, select: LIST_SELECT, orderBy: [{ createdAt: "desc" }, { number: "desc" }], skip: page.skip, take: page.take }),
    db.change.count({ where }),
  ]);
  return { rows, total };
}

// What the read-only page shows, and no more: no notes, work log, roles, votes, links or files.
const PAGE_SELECT = {
  ...LIST_SELECT,
  description: true,
  scheduledStart: true,
  scheduledEnd: true,
  reason: { select: { name: true } },
} satisfies Prisma.ChangeSelect;
export type MyChange = Prisma.ChangeGetPayload<{ select: typeof PAGE_SELECT }>;

/** The person's own change by its number, or null: someone else's is not told apart from none. */
export async function myChange(userId: string, number: number): Promise<MyChange | null> {
  if (!Number.isInteger(number) || number <= 0) return null;
  return db.change.findFirst({ where: { AND: [myChangesWhere(userId), { number }] }, select: PAGE_SELECT });
}

/** The form's two lists: the active change types and reasons, as the console's form offers them. */
export async function raiseOptions() {
  const order = [{ sortOrder: "asc" as const }, { name: "asc" as const }];
  const [types, reasons] = await Promise.all([
    db.changeType.findMany({ where: { isActive: true }, orderBy: order, select: { id: true, name: true } }),
    db.changeReason.findMany({ where: { isActive: true }, orderBy: order, select: { id: true, name: true } }),
  ]);
  return { types, reasons };
}

export type RaiseResult = { ok: true; number: number } | { ok: false; error: string; fieldErrors?: Record<string, string[]> };

/**
 * Raises a change from the portal's form. The person becomes its requester; the workflow, first
 * stage and status are what any new change of that type gets (createChange), and nothing else is
 * set: no owner, template, approvers or roles. Refused without the right.
 */
export async function raiseChange(user: CurrentUser, input: RaiseInput): Promise<RaiseResult> {
  if (!mayRaiseChanges(user)) return { ok: false, error: NO_RIGHT };
  const text = (k: RaiseField) => (input[k] ?? "").trim();
  const fieldErrors: Record<string, string[]> = {};
  // The lists are the active ones: an id typed into the request that is not offered is refused.
  const { types, reasons } = await raiseOptions();
  const changeTypeId = text("changeTypeId") || null;
  const reasonId = text("reasonId") || null;
  if (changeTypeId && !types.some((t) => t.id === changeTypeId)) fieldErrors.changeTypeId = ["Pick one of the choices."];
  if (reasonId && !reasons.some((r) => r.id === reasonId)) fieldErrors.reasonId = ["Pick one of the choices."];
  const zone = zoneOf(user);
  const when = (k: "scheduledStart" | "scheduledEnd") => {
    const v = text(k);
    if (!v) return null;
    const d = fromLocalInput(v, zone);
    if (Number.isNaN(d.getTime())) fieldErrors[k] = ["Enter a date and time."];
    return d;
  };
  const scheduledStart = when("scheduledStart");
  const scheduledEnd = when("scheduledEnd");
  // The title and the order of the dates are checked by the change's own rules, below; a title
  // left empty is reported with the rest.
  if (!text("title")) fieldErrors.title = ["Enter a title."];
  if (Object.keys(fieldErrors).length) return { ok: false, error: "Check the highlighted fields.", fieldErrors };
  try {
    const { change } = await createChange(
      { title: text("title"), description: text("description") || null, changeTypeId, reasonId, scheduledStart, scheduledEnd, requesterId: user.id },
      { id: user.id, name: user.name, type: "user" },
    );
    return { ok: true, number: change.number };
  } catch (err) {
    if (err instanceof ChangeError) return { ok: false, error: err.message, fieldErrors: err.fieldErrors };
    throw err;
  }
}

/**
 * The id of the "Change requester" role. The seed creates it on a new desk; a desk that was
 * running before Phase 364 gets it here, the first time an administrator ticks the box, so no
 * migration carries rows.
 */
export async function changeRequesterRoleId(tx: Tx | typeof db = db): Promise<string> {
  const found = await tx.role.findUnique({ where: { name: CHANGE_REQUESTER_ROLE }, select: { id: true } });
  if (found) return found.id;
  const def = SYSTEM_ROLES.find((r) => r.name === CHANGE_REQUESTER_ROLE)!;
  const role = await tx.role.create({
    data: { name: def.name, description: def.description, isSystem: true, permissions: { create: def.grants.map((g) => ({ module: g.module, action: g.action, scope: g.scope })) } },
    select: { id: true },
  });
  return role.id;
}

/** Does this person hold the "Change requester" role? (The box on the requester's form.) */
export async function holdsChangeRequesterRole(userId: string) {
  return Boolean(await db.userRole.findFirst({ where: { userId, role: { name: CHANGE_REQUESTER_ROLE } }, select: { userId: true } }));
}
