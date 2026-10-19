// Activities: standalone work for the team, not tied to a request, problem, change or release
// (e.g. "Renew the SSL certificate"). Every technician can see them; the owner, the creator and
// members of the activity's group can change them; only the creator can delete one.
import * as z from "zod";
import type { Prisma, TaskStatus } from "@/generated/prisma/client";
import { audit } from "@/lib/audit";
import { db } from "@/lib/db";
import { appUrl, enqueueEmail, renderEmailHtml } from "@/lib/mail/outbox";
import { getSetting } from "@/lib/settings";
import { completeMessage, missingToComplete, taskDateErrors, TaskFieldsSchema } from "@/lib/tasks/fields";

export type ActivityUser = { id: string; name: string; userType: "REQUESTER" | "TECHNICIAN"; groupIds: string[] };

export class ActivityError extends Error {
  constructor(
    message: string,
    public fieldErrors?: Record<string, string[]>,
  ) {
    super(message);
  }
}

const STATUSES = ["OPEN", "IN_PROGRESS", "ON_HOLD", "COMPLETED", "CANCELED"] as const satisfies readonly TaskStatus[];
const DONE: TaskStatus[] = ["COMPLETED", "CANCELED"];
export const TASK_STATUS_LABEL: Record<TaskStatus, string> = { OPEN: "Open", IN_PROGRESS: "In progress", ON_HOLD: "On hold", COMPLETED: "Completed", CANCELED: "Canceled" };
export const ACTIVITY_STATUSES = STATUSES;

export const ActivitySchema = TaskFieldsSchema.extend({
  title: z.string().trim().min(1, { error: "Enter a title." }).max(250),
  description: z.string().trim().max(5000).nullish(),
  ownerId: z.string().min(1).nullish(),
  groupId: z.string().min(1).nullish(),
  dueAt: z.date({ error: "Pick a date and time." }).nullish(),
  status: z.enum(STATUSES).optional(),
});
export type ActivityInput = z.input<typeof ActivitySchema>;

/** Activities the person may see: every technician sees all of them. */
export function activityWhereFor(user: ActivityUser, action: "view" | "edit" | "delete"): Prisma.ActivityWhereInput | null {
  if (user.userType !== "TECHNICIAN") return null;
  if (action === "view") return {};
  if (action === "delete") return { createdById: user.id };
  return { OR: [{ ownerId: user.id }, { createdById: user.id }, ...(user.groupIds.length ? [{ groupId: { in: user.groupIds } }] : [])] };
}

function parse(input: unknown, partial = false) {
  const r = (partial ? ActivitySchema.partial() : ActivitySchema).safeParse(input);
  if (!r.success) throw new ActivityError("Check the highlighted fields.", z.flattenError(r.error).fieldErrors as Record<string, string[]>);
  return r.data;
}

async function checkPeople(data: { ownerId?: string | null; groupId?: string | null }) {
  if (data.ownerId) {
    const u = await db.user.findUnique({ where: { id: data.ownerId }, select: { isActive: true, userType: true } });
    if (!u?.isActive || u.userType !== "TECHNICIAN") throw new ActivityError("The owner must be an active technician.", { ownerId: ["Choose an active technician."] });
  }
  if (data.groupId && !(await db.technicianGroup.findUnique({ where: { id: data.groupId }, select: { id: true } }))) {
    throw new ActivityError("That group no longer exists.", { groupId: ["Choose another group."] });
  }
}

async function notifyOwner(tx: Prisma.TransactionClient, a: { id: string; title: string; ownerId: string | null }, actor: ActivityUser) {
  if (!a.ownerId || a.ownerId === actor.id) return;
  const owner = await tx.user.findUnique({ where: { id: a.ownerId }, select: { email: true, name: true, isActive: true } });
  if (!owner?.isActive) return;
  const url = `${appUrl()}/activities/${a.id}`;
  const lines = [`Hello ${owner.name},`, `${actor.name} gave you an activity: ${a.title}.`];
  await enqueueEmail(
    { to: [owner.email], subject: `Activity for you: ${a.title}`, text: `${lines.join("\n\n")}\n\n${url}`, html: renderEmailHtml("Activity for you", lines, { label: "Open the activity", url }), entityType: "Activity", entityId: a.id },
    tx,
  );
}

export async function createActivity(input: ActivityInput, actor: ActivityUser) {
  if (!activityWhereFor(actor, "view")) throw new ActivityError("Activities are for technicians.");
  const data = parse(input) as z.output<typeof ActivitySchema>;
  await checkPeople(data);
  const dateErrors = taskDateErrors(data);
  if (dateErrors) throw new ActivityError("Check the dates.", dateErrors);
  if (data.status === "COMPLETED") await checkClosable(data);
  return db.$transaction(async (tx) => {
    const a = await tx.activity.create({ data: { ...data, status: data.status ?? "OPEN", createdById: actor.id, completedAt: data.status && DONE.includes(data.status) ? new Date() : null } });
    await audit({ actorId: actor.id, action: "activity.created", entityType: "Activity", entityId: a.id, changes: { title: a.title } }, tx);
    await notifyOwner(tx, a, actor);
    return a;
  });
}

export async function updateActivity(id: string, patch: Partial<ActivityInput>, actor: ActivityUser) {
  const where = activityWhereFor(actor, "edit");
  const current = where ? await db.activity.findFirst({ where: { AND: [where, { id }] } }) : null;
  if (!current) throw new ActivityError("You cannot change this activity.");
  const data = parse(patch, true) as Partial<z.output<typeof ActivitySchema>>;
  await checkPeople(data);
  const merged = { ...current, ...data };
  const dateErrors = taskDateErrors(merged);
  if (dateErrors) throw new ActivityError("Check the dates.", dateErrors);
  if (data.status === "COMPLETED" && current.status !== "COMPLETED") await checkClosable(merged);
  return db.$transaction(async (tx) => {
    const status = data.status ?? current.status;
    const completedAt = DONE.includes(status) ? (current.completedAt ?? new Date()) : null;
    // Guarded on updatedAt so two people saving at once do not silently overwrite each other.
    const n = await tx.activity.updateMany({ where: { id, updatedAt: current.updatedAt }, data: { ...data, completedAt } });
    if (n.count !== 1) throw new ActivityError("Someone else changed this activity. Reload and try again.");
    const changed = Object.keys(data).filter((k) => String((data as Record<string, unknown>)[k] ?? "") !== String((current as Record<string, unknown>)[k] ?? ""));
    await audit({ actorId: actor.id, action: "activity.updated", entityType: "Activity", entityId: id, changes: { fields: changed, ...(data.status && data.status !== current.status ? { from: current.status, to: data.status } : {}) } }, tx);
    const after = await tx.activity.findUniqueOrThrow({ where: { id } });
    if (after.ownerId !== current.ownerId) await notifyOwner(tx, after, actor);
    return after;
  });
}

/** Task closure rules: the mandatory fields must be filled before an activity is completed. */
async function checkClosable(task: Parameters<typeof missingToComplete>[0]) {
  const missing = missingToComplete(task, (await getSetting("closureRules")).task.requiredFields);
  if (missing.length) throw new ActivityError(completeMessage(missing), { status: [completeMessage(missing)] });
}

export async function deleteActivity(id: string, actor: ActivityUser) {
  const where = activityWhereFor(actor, "delete");
  const { count } = where ? await db.activity.deleteMany({ where: { AND: [where, { id }] } }) : { count: 0 };
  if (!count) throw new ActivityError("Only the person who created an activity can delete it.");
  await audit({ actorId: actor.id, action: "activity.deleted", entityType: "Activity", entityId: id });
}

/** An activity raised by the system (a maintenance schedule), not by a person. */
export async function createScheduledActivity(input: { title: string; description: string | null; ownerId: string | null; groupId: string | null; dueAt: Date | null }, source: string) {
  const data = parse(input) as z.output<typeof ActivitySchema>;
  await checkPeople(data);
  return db.$transaction(async (tx) => {
    const a = await tx.activity.create({ data: { ...data, status: "OPEN" } });
    await tx.auditLog.create({ data: { actorType: "system", action: "activity.created", entityType: "Activity", entityId: a.id, changes: { title: a.title, source } } });
    await notifyOwner(tx, a, { id: "", name: source, userType: "TECHNICIAN", groupIds: [] });
    return a;
  });
}
