// Phase 186: a project template's Members and Settings, as the reference has them. Members are
// people with a project role; each project made from the template starts with them (service.ts,
// saveProject). The settings are the project rules (rules.ts), copied to each such project as
// they are. Admin only (Setup > Templates). Server only.
import type { Prisma } from "@/generated/prisma/client";
import { audit } from "@/lib/audit";
import { db } from "@/lib/db";
import { EXCLUSIVE, readRules, ruleLabel, type ProjectRules, type RuleKey } from "./rules";
import { ProjectError } from "./service";
import { templateTasks } from "./templates";

type Tx = Prisma.TransactionClient;
const TEMPLATE = "ProjectTemplate";

/** The template's members, by name, with what the tasks box and the Members panel show. */
export async function templateMembers(templateId: string) {
  return db.projectTemplateMember.findMany({
    where: { templateId },
    orderBy: { user: { name: "asc" } },
    select: { userId: true, user: { select: { id: true, name: true, email: true, isActive: true } }, role: { select: { id: true, name: true, isActive: true } } },
  });
}

/** Takes a person off the template's tasks they own (the owner must be a member). */
async function dropOwner(tx: Tx, templateId: string, userId: string) {
  const t = await tx.projectTemplate.findUniqueOrThrow({ where: { id: templateId }, select: { tasks: true } });
  const tasks = templateTasks(t.tasks);
  if (!tasks.some((x) => x.owner === userId)) return 0;
  await tx.projectTemplate.update({ where: { id: templateId }, data: { tasks: tasks.map((x) => (x.owner === userId ? { ...x, owner: null } : x)) } });
  return tasks.filter((x) => x.owner === userId).length;
}

/**
 * Adds a person to the template in a role, changes their role, or (no role) removes them; a
 * removed member no longer owns the template's tasks. People and roles must be active to be
 * added or given; removing anyone is allowed.
 */
export async function setTemplateMember(templateId: string, userId: string, roleId: string | null, actorId: string) {
  return db.$transaction(async (tx) => {
    const template = await tx.projectTemplate.findUnique({ where: { id: templateId }, select: { id: true } });
    if (!template) throw new ProjectError("That template no longer exists.");
    const user = await tx.user.findUnique({ where: { id: userId }, select: { name: true, isActive: true } });
    if (!user) throw new ProjectError("That person no longer exists.");
    const existing = await tx.projectTemplateMember.findUnique({ where: { templateId_userId: { templateId, userId } }, select: { roleId: true } });
    if (!roleId) {
      if (!existing) return { dropped: 0 };
      await tx.projectTemplateMember.delete({ where: { templateId_userId: { templateId, userId } } });
      const dropped = await dropOwner(tx, templateId, userId);
      await audit({ actorId, action: "update", entityType: TEMPLATE, entityId: templateId, changes: { memberRemoved: user.name, ...(dropped ? { tasksWithoutOwner: dropped } : {}) } }, tx);
      return { dropped };
    }
    if (!user.isActive) throw new ProjectError("Choose an active person.", { userId: ["This account is switched off."] });
    const role = await tx.projectRole.findUnique({ where: { id: roleId }, select: { id: true, name: true, isActive: true } });
    if (!role || (!role.isActive && role.id !== existing?.roleId)) throw new ProjectError("Check the highlighted fields.", { roleId: ["Choose an active role."] });
    if (existing?.roleId === roleId) return { dropped: 0 };
    await tx.projectTemplateMember.upsert({ where: { templateId_userId: { templateId, userId } }, update: { roleId }, create: { templateId, userId, roleId } });
    await audit({ actorId, action: "update", entityType: TEMPLATE, entityId: templateId, changes: { memberSet: `${user.name} (${role.name})` } }, tx);
    return { dropped: 0 };
  });
}

export const TEMPLATE_MEMBER_OPS = ["delete", "role"] as const;
export type TemplateMemberOp = (typeof TEMPLATE_MEMBER_OPS)[number];
export const isTemplateMemberOp = (v: unknown): v is TemplateMemberOp => typeof v === "string" && (TEMPLATE_MEMBER_OPS as readonly string[]).includes(v);

/** Delete or Assign Project Role on the members selected on the template's Members panel. */
export async function bulkTemplateMembers(templateId: string, rawIds: string[], op: TemplateMemberOp, roleId: string | null, actorId: string): Promise<{ ok?: true; message?: string; error?: string }> {
  const ids = [...new Set(rawIds.filter(Boolean))].slice(0, 500);
  if (!ids.length) return { error: "Select at least one member." };
  if (op === "role" && !roleId) return { error: "Choose the project role." };
  const members = new Set((await db.projectTemplateMember.findMany({ where: { templateId, userId: { in: ids } }, select: { userId: true } })).map((m) => m.userId));
  let done = 0;
  let reason: string | undefined;
  for (const userId of ids.filter((id) => members.has(id))) {
    try {
      await setTemplateMember(templateId, userId, op === "delete" ? null : roleId, actorId);
      done++;
    } catch (err) {
      if (!(err instanceof ProjectError)) throw err;
      reason ??= Object.values(err.fieldErrors ?? {})[0]?.[0] ?? err.message;
    }
  }
  const word = op === "delete" ? "removed" : "given the role";
  const skipped = ids.length - done;
  const message = `${done} member(s) ${word}.${skipped ? ` ${skipped} could not be ${op === "delete" ? "removed" : "given it"}${reason ? `: ${reason}` : "."}` : ""}`;
  return done ? { ok: true, message } : { error: message };
}

/** Turns one of the template's rules on or off; turning one on turns off the rule it excludes. */
export async function setTemplateRule(templateId: string, key: RuleKey, on: boolean, actorId: string): Promise<ProjectRules> {
  return db.$transaction(async (tx) => {
    // One switch at a time: two admins turning on two rules both keep theirs (as saveProjectRule).
    await tx.$queryRaw`SELECT id FROM "ProjectTemplate" WHERE id = ${templateId} FOR UPDATE`;
    const t = await tx.projectTemplate.findUnique({ where: { id: templateId }, select: { settings: true } });
    if (!t) throw new ProjectError("That template no longer exists.");
    const rules = readRules(t.settings);
    if (rules[key] === on) return rules;
    const next = { ...rules, [key]: on };
    const other = on ? EXCLUSIVE[key] : undefined;
    const turnedOff = other && next[other] ? other : null;
    if (turnedOff) next[turnedOff] = false;
    await tx.projectTemplate.update({ where: { id: templateId }, data: { settings: next } });
    await audit({ actorId, action: "update", entityType: TEMPLATE, entityId: templateId, changes: { setting: `${on ? "Turned on" : "Turned off"}: ${ruleLabel(key)}${turnedOff ? `. Turned off: ${ruleLabel(turnedOff)}` : ""}` } }, tx);
    return next;
  });
}
