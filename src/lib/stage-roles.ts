// Change and release roles (Setup > Change roles / Release roles) and what they allow per
// stage: View, Edit and Approve. Built-in roles live in the record's own columns (and the CAB
// for changes); custom roles in ChangeRoleHolder / ReleaseRoleHolder.
//
// Who may edit a stage:
// - edit at ALL in Setup (the module permission): always;
// - someone who holds a role on the record (other than Requester or CAB member, which only add
//   rights: the person who raised a change, or sits on its board, keeps their module rights): the current stage when one of their roles has
//   Edit on it; a later stage likewise (planning ahead); an earlier stage when one of their
//   roles has Edit on it and "edit earlier stages" and the change is not approved yet;
// - anyone else: as the module permission's scope allows (unchanged).
// A stage needs a sign-off when the record has someone in a role with Approve on it (the CAB
// role on the CAB stage keeps CAB voting).
import type { Prisma } from "@/generated/prisma/client";
import { parseRoleFilter, roleFilterWhere } from "@/lib/role-filter";
import { CHANGE_ROLES, CHANGE_STAGE_LABEL, CHANGE_STAGES } from "@/lib/changes/stages";
import { db } from "@/lib/db";
import { scopeFor } from "@/lib/permissions";
import { RELEASE_ROLES, RELEASE_STAGE_LABEL, RELEASE_STAGES } from "@/lib/releases/stages";
import type { ScopedUser } from "@/lib/requests/scope";

type Tx = Prisma.TransactionClient | typeof db;
export type StageModuleKey = "CHANGE" | "RELEASE";
export type StageGrant = { view: boolean; edit: boolean; approve: boolean };
export type StagePermissions = Record<string, StageGrant>;

export const MODULE_INFO = {
  CHANGE: { permission: "changes", stages: CHANGE_STAGES as readonly { key: string; label: string }[], labels: CHANGE_STAGE_LABEL, roles: CHANGE_ROLES as readonly { key: string; field: string; label: string }[], noun: "change" },
  RELEASE: { permission: "releases", stages: RELEASE_STAGES as readonly { key: string; label: string }[], labels: RELEASE_STAGE_LABEL, roles: RELEASE_ROLES as readonly { key: string; field: string; label: string }[], noun: "release" },
} as const;

/** The column a built-in role is stored in, or null (custom roles, and the CAB). */
export function builtinField(module: StageModuleKey, key: string) {
  return MODULE_INFO[module].roles.find((r) => r.key === key)?.field ?? null;
}

/** A role's stored grid made complete for the module's stages; Edit or Approve include View. */
export function normalizeStagePermissions(module: StageModuleKey, raw: unknown): StagePermissions {
  const r = raw && typeof raw === "object" ? (raw as Record<string, Partial<Record<keyof StageGrant, unknown>>>) : {};
  const out: StagePermissions = {};
  for (const { key } of MODULE_INFO[module].stages) {
    const g = r[key] ?? {};
    const edit = g.edit === true;
    const approve = g.approve === true;
    out[key] = { view: g.view === true || edit || approve, edit, approve };
  }
  return out;
}

/** The grid posted by the role form: checkboxes named "<stage>.<view|edit|approve>". */
export function stagePermissionsFromForm(module: StageModuleKey, formData: FormData): StagePermissions {
  const raw: Record<string, Record<string, boolean>> = {};
  for (const { key } of MODULE_INFO[module].stages) {
    raw[key] = { view: formData.get(`${key}.view`) === "on", edit: formData.get(`${key}.edit`) === "on", approve: formData.get(`${key}.approve`) === "on" };
  }
  return normalizeStagePermissions(module, raw);
}

export type StageRoleRow = { id: string; key: string; name: string; systemKey: string | null; playedBy: "ALL_USERS" | "TECHNICIANS"; editEarlier: boolean; addApprovals: boolean; deleteApprovals: boolean; isActive: boolean; permissions: StagePermissions };

/** Every role of the module (active or not), in display order. */
export async function loadStageRoles(module: StageModuleKey, tx: Tx = db): Promise<StageRoleRow[]> {
  const rows = await tx.stageRole.findMany({ where: { module }, orderBy: [{ sortOrder: "asc" }, { name: "asc" }] });
  return rows.map((r) => ({ id: r.id, key: r.key, name: r.name, systemKey: r.systemKey, playedBy: r.playedBy, editEarlier: r.editEarlier, addApprovals: r.addApprovals, deleteApprovals: r.deleteApprovals, isActive: r.isActive, permissions: normalizeStagePermissions(module, r.permissions) }));
}

/** The record with what the role checks need: its stage, its built-in role columns, its CAB and workflow. */
async function loadRecord(module: StageModuleKey, id: string, tx: Tx) {
  if (module === "CHANGE") {
    const c = await tx.change.findUnique({ where: { id }, include: { workflow: { select: { stages: true } }, roleHolders: true, cab: { select: { members: { select: { userId: true } } } } } });
    if (!c) return null;
    return { record: c as unknown as Record<string, unknown>, stage: c.stage, stages: c.workflow.stages, holders: c.roleHolders, cabMembers: c.cab?.members.map((m) => m.userId) ?? [], approved: c.cabStatus === "APPROVED" };
  }
  const r = await tx.release.findUnique({ where: { id }, include: { roleHolders: true } });
  if (!r) return null;
  return { record: r as unknown as Record<string, unknown>, stage: r.stage, stages: RELEASE_STAGES.map((s) => s.key) as string[], holders: r.roleHolders, cabMembers: [] as string[], approved: false };
}
type LoadedRecord = NonNullable<Awaited<ReturnType<typeof loadRecord>>>;

/** Whether `userId` holds `role` on the record. */
function holds(module: StageModuleKey, loaded: LoadedRecord, role: StageRoleRow, userId: string) {
  if (role.systemKey === "cab") return loaded.cabMembers.includes(userId);
  const field = role.systemKey ? builtinField(module, role.systemKey) : null;
  if (field) return loaded.record[field] === userId;
  return loaded.holders.some((h) => h.roleId === role.id && h.userId === userId);
}

/** Everyone holding `role` on the record. */
function holdersOf(module: StageModuleKey, loaded: LoadedRecord, role: StageRoleRow): string[] {
  if (role.systemKey === "cab") return loaded.cabMembers;
  const field = role.systemKey ? builtinField(module, role.systemKey) : null;
  if (field) return loaded.record[field] ? [loaded.record[field] as string] : [];
  return loaded.holders.filter((h) => h.roleId === role.id).map((h) => h.userId);
}

export type StageRights = {
  /** Holds at least one role on the record. */
  holder: boolean;
  /** The names of the roles they hold. */
  roles: string[];
  canView: (stage: string) => boolean;
  canEdit: (stage: string) => boolean;
  /** Release approval levels: add, and delete (Setup > Release roles). */
  canAddApprovals: (stage: string) => boolean;
  canDeleteApprovals: (stage: string) => boolean;
  canApprove: (stage: string) => boolean;
  /** The record's current stage. */
  stage: string;
};

/**
 * What one person may do on one change or release, stage by stage. Callers check the module
 * permission's scope first (the record must be one the person may edit at all).
 */
export async function stageRights(user: ScopedUser, module: StageModuleKey, id: string, tx: Tx = db): Promise<StageRights | null> {
  const loaded = await loadRecord(module, id, tx);
  if (!loaded) return null;
  const held = (await loadStageRoles(module, tx)).filter((r) => holds(module, loaded, r, user.id));
  // Requester and CAB member never narrow what someone may do; the other roles define it.
  const roles = held.filter((r) => r.systemKey !== "requester" && r.systemKey !== "cab");
  const editAll = scopeFor(user.grants, MODULE_INFO[module].permission, "edit") === "ALL";
  const editScope = Boolean(scopeFor(user.grants, MODULE_INFO[module].permission, "edit"));
  const any = (stage: string, what: keyof StageGrant) => roles.some((r) => r.permissions[stage]?.[what]);
  const at = (stage: string) => loaded.stages.indexOf(stage);
  const current = at(loaded.stage);
  const canEdit = (stage: string) => {
    if (!editScope) return false;
    if (editAll || !roles.length) return true;
    if (!any(stage, "edit")) return false;
    if (at(stage) >= current) return true;
    return roles.some((r) => r.editEarlier && r.permissions[stage]?.edit) && !loaded.approved;
  };
  return {
    holder: roles.length > 0,
    roles: held.map((r) => r.name),
    stage: loaded.stage,
    canView: (stage) => !roles.length || editAll || any(stage, "view"),
    canEdit,
    // Release approval levels (Phase 135): on a stage the person edits, when a role they hold allows it.
    // People with full edit rights, or holding no role, keep them, as they keep editing.
    canAddApprovals: (stage) => canEdit(stage) && (editAll || !roles.length || roles.some((r) => r.addApprovals)),
    canDeleteApprovals: (stage) => canEdit(stage) && (editAll || !roles.length || roles.some((r) => r.deleteApprovals)),
    // The CAB role approves through CAB votes, not a stage sign-off.
    canApprove: (stage) => held.some((r) => r.permissions[stage]?.approve && !(module === "CHANGE" && r.systemKey === "cab")),
  };
}

/** The sign-off a stage needs: who may give it (by role) and whether it has been given. */
export async function stageSignOff(module: StageModuleKey, id: string, stage: string | null = null, tx: Tx = db) {
  const loaded = await loadRecord(module, id, tx);
  if (!loaded) return null;
  const at = stage ?? loaded.stage;
  // The CAB stage keeps CAB voting.
  const roles = (await loadStageRoles(module, tx)).filter((r) => r.permissions[at]?.approve && !(module === "CHANGE" && r.systemKey === "cab"));
  const approverIds = [...new Set(roles.flatMap((r) => holdersOf(module, loaded, r)))];
  const given = approverIds.length
    ? await tx.stageApproval.findFirst({ where: { ...(module === "CHANGE" ? { changeId: id } : { releaseId: id }), stage: at }, include: { user: { select: { name: true } } }, orderBy: { createdAt: "desc" } })
    : null;
  return { stage: at, label: MODULE_INFO[module].labels[at] ?? at, approverIds, needed: approverIds.length > 0, given };
}

export class StageRoleError extends Error {
  constructor(
    message: string,
    public fieldErrors?: Record<string, string[]>,
  ) {
    super(message);
  }
}

/**
 * Records a sign-off of the record's current stage by `userId`, who must hold a role that may
 * approve it. Returns false when it was already signed off.
 */
export async function approveStage(tx: Prisma.TransactionClient, module: StageModuleKey, id: string, userId: string, comment: string | null) {
  const signOff = await stageSignOff(module, id, null, tx);
  if (!signOff) throw new StageRoleError(`That ${MODULE_INFO[module].noun} no longer exists.`);
  if (!signOff.approverIds.includes(userId)) throw new StageRoleError(`You cannot sign off the ${signOff.label} stage.`);
  if (signOff.given) return false;
  await tx.stageApproval.create({ data: { ...(module === "CHANGE" ? { changeId: id } : { releaseId: id }), stage: signOff.stage, userId, comment: comment?.trim() || null } });
  return true;
}

/**
 * Before the record leaves its current stage: the sign-off must be there. The person moving
 * it on gives it themselves when their role may. Returns a message when it is missing.
 */
export async function checkSignOffBeforeLeaving(tx: Prisma.TransactionClient, module: StageModuleKey, id: string, actorId: string | null) {
  const signOff = await stageSignOff(module, id, null, tx);
  if (!signOff?.needed || signOff.given) return null;
  if (actorId && signOff.approverIds.includes(actorId)) {
    await tx.stageApproval.create({ data: { ...(module === "CHANGE" ? { changeId: id } : { releaseId: id }), stage: signOff.stage, userId: actorId, comment: "Signed off when moving on." } });
    return null;
  }
  const names = await tx.user.findMany({ where: { id: { in: signOff.approverIds } }, select: { name: true }, orderBy: { name: "asc" } });
  return `The ${signOff.label} stage waits for a sign-off by ${names.map((n) => n.name).join(" or ")}.`;
}

/** Going back to `target`: the sign-offs of that stage and every later one no longer stand. */
export async function clearSignOffsFrom(tx: Prisma.TransactionClient, module: StageModuleKey, id: string, stages: string[], target: string) {
  const from = stages.indexOf(target);
  const dropped = stages.filter((_, i) => i >= from);
  await tx.stageApproval.deleteMany({ where: { ...(module === "CHANGE" ? { changeId: id } : { releaseId: id }), stage: { in: dropped } } });
}

/**
 * Stage sign-offs waiting on a person: records in a stage that one of their roles may approve,
 * not signed off yet, not closed or in the trash.
 */
export async function pendingSignOffs(userId: string, tx: Tx = db) {
  const out: { module: StageModuleKey; id: string; number: number; title: string; stage: string; stageLabel: string }[] = [];
  for (const kind of ["CHANGE", "RELEASE"] as const) {
    const roles = (await loadStageRoles(kind, tx)).filter((r) => !(kind === "CHANGE" && r.systemKey === "cab"));
    const or: Record<string, unknown>[] = [];
    for (const r of roles) {
      const field = r.systemKey ? builtinField(kind, r.systemKey) : null;
      const holder = field ? { [field]: userId } : { roleHolders: { some: { roleId: r.id, userId } } };
      for (const [stage, g] of Object.entries(r.permissions)) if (g.approve) or.push({ stage, ...holder, stageApprovals: { none: { stage } } });
    }
    if (!or.length) continue;
    const where = { isDeleted: false, completedAt: null, OR: or };
    const rows =
      kind === "CHANGE"
        ? await tx.change.findMany({ where: where as Prisma.ChangeWhereInput, select: { id: true, number: true, title: true, stage: true }, orderBy: { createdAt: "asc" }, take: 100 })
        : await tx.release.findMany({ where: where as Prisma.ReleaseWhereInput, select: { id: true, number: true, title: true, stage: true }, orderBy: { createdAt: "asc" }, take: 100 });
    for (const r of rows) out.push({ module: kind, ...r, stageLabel: MODULE_INFO[kind].labels[r.stage] ?? r.stage });
  }
  return out;
}

/** Keys and labels for a status's "email these roles" list: the module's active roles (and their holders' kinds). */
export async function notifyRoleOptions(module: StageModuleKey) {
  const roles = await loadStageRoles(module);
  return roles.filter((r) => r.isActive).map((r) => ({ value: r.key, label: r.systemKey === "cab" ? "CAB members" : r.name }));
}

/**
 * Phase 200: the record's active roles in Setup order, each with the people holding it (built-in
 * columns, custom holders, and a change's CAB members as "CAB members"). Null when the record is gone.
 */
export async function recordRoleHolders(module: StageModuleKey, id: string, tx: Tx = db) {
  const loaded = await loadRecord(module, id, tx);
  if (!loaded) return null;
  return (await loadStageRoles(module, tx))
    .filter((r) => r.isActive)
    .map((r) => ({ key: r.key, label: r.systemKey === "cab" ? "CAB members" : r.name, userIds: [...new Set(holdersOf(module, loaded, r))] }));
}

/** People in the given role keys on a record: built-in columns and custom holders (the CAB is the caller's). */
export async function holdersOfKeys(module: StageModuleKey, id: string, keys: string[], tx: Tx = db) {
  if (!keys.length) return [];
  const loaded = await loadRecord(module, id, tx);
  if (!loaded) return [];
  const roles = (await loadStageRoles(module, tx)).filter((r) => keys.includes(r.key) && r.systemKey !== "cab");
  return [...new Set(roles.flatMap((r) => holdersOf(module, loaded, r)))];
}

export type RoleChange = { field: string; label: string; from: string | null; to: string | null };

/**
 * Sets who holds the record's custom roles from a form (`wanted`: role id -> user id, or null
 * to clear). A role must be active to be given, and a technicians-only role goes only to a
 * technician. Returns the history entries and who gained or lost a role.
 */
export async function syncRoleHolders(tx: Prisma.TransactionClient, module: StageModuleKey, id: string, wanted: Record<string, string | null>) {
  const roleIds = Object.keys(wanted);
  const changes: RoleChange[] = [];
  const gained: { userId: string; label: string }[] = [];
  const lost: { userId: string; label: string }[] = [];
  if (!roleIds.length) return { changes, gained, lost };
  const roles = await tx.stageRole.findMany({ where: { id: { in: roleIds }, module, systemKey: null } });
  const current =
    module === "CHANGE"
      ? await tx.changeRoleHolder.findMany({ where: { changeId: id, roleId: { in: roleIds } } })
      : await tx.releaseRoleHolder.findMany({ where: { releaseId: id, roleId: { in: roleIds } } });
  const errors: Record<string, string[]> = {};
  const names = new Map((await tx.user.findMany({ where: { id: { in: [...Object.values(wanted).filter((v): v is string => Boolean(v)), ...current.map((c) => c.userId)] } }, select: { id: true, name: true, userType: true, isActive: true } })).map((u) => [u.id, u]));
  for (const role of roles) {
    const before = current.find((c) => c.roleId === role.id)?.userId ?? null;
    const after = wanted[role.id] || null;
    if (before === after) continue;
    if (after) {
      const u = names.get(after);
      if (!role.isActive) errors[`role:${role.id}`] = ["This role is switched off; it cannot be given."];
      else if (!u?.isActive) errors[`role:${role.id}`] = ["Choose an active person."];
      else if (role.playedBy === "TECHNICIANS" && u.userType !== "TECHNICIAN") errors[`role:${role.id}`] = [`${role.name} can only be played by a technician.`];
    }
  }
  if (Object.keys(errors).length) throw new StageRoleError("Check the highlighted fields.", errors);
  await checkRoleFilters(
    tx,
    module,
    roles.map((role) => {
      const before = current.find((c) => c.roleId === role.id)?.userId ?? null;
      const after = wanted[role.id] || null;
      return { key: role.key, field: `role:${role.id}`, userId: after !== before ? after : null };
    }),
  );
  for (const role of roles) {
    const before = current.find((c) => c.roleId === role.id)?.userId ?? null;
    const after = wanted[role.id] || null;
    if (before === after) continue;
    if (module === "CHANGE") {
      if (after) await tx.changeRoleHolder.upsert({ where: { changeId_roleId: { changeId: id, roleId: role.id } }, update: { userId: after }, create: { changeId: id, roleId: role.id, userId: after } });
      else await tx.changeRoleHolder.deleteMany({ where: { changeId: id, roleId: role.id } });
    } else if (after) await tx.releaseRoleHolder.upsert({ where: { releaseId_roleId: { releaseId: id, roleId: role.id } }, update: { userId: after }, create: { releaseId: id, roleId: role.id, userId: after } });
    else await tx.releaseRoleHolder.deleteMany({ where: { releaseId: id, roleId: role.id } });
    changes.push({ field: `role:${role.key}`, label: role.name, from: before ? (names.get(before)?.name ?? null) : null, to: after ? (names.get(after)?.name ?? null) : null });
    if (after) gained.push({ userId: after, label: role.name });
    if (before) lost.push({ userId: before, label: role.name });
  }
  return { changes, gained, lost };
}

/**
 * People given roles must pass each role's user filter (Setup > roles: Filter users based on
 * criteria). `picks` names the role by key and the form field an error goes to; only people
 * newly given a role are checked, so a filter set later does not undo who holds it.
 */
export async function checkRoleFilters(tx: Prisma.TransactionClient, module: StageModuleKey, picks: { key: string; field: string; userId: string | null | undefined }[]) {
  const wanted = picks.filter((p): p is { key: string; field: string; userId: string } => Boolean(p.userId));
  if (!wanted.length) return;
  const roles = await tx.stageRole.findMany({ where: { module, key: { in: wanted.map((p) => p.key) } }, select: { key: true, name: true, userFilter: true } });
  const errors: Record<string, string[]> = {};
  for (const p of wanted) {
    const role = roles.find((r) => r.key === p.key);
    const where = role ? roleFilterWhere(parseRoleFilter(role.userFilter)) : null;
    if (!where) continue;
    if (!(await tx.user.count({ where: { AND: [{ id: p.userId }, where] } }))) errors[p.field] = [`${role!.name} is for people who meet the role's criteria (Setup > roles).`];
  }
  if (Object.keys(errors).length) throw new StageRoleError("Check the highlighted fields.", errors);
}

/** The custom role fields a form posted ("role:<id>"), when the form had them ("rolesPresent"). */
export function readRoleHolders(formData: FormData): Record<string, string | null> | undefined {
  if (!formData.has("rolesPresent")) return undefined;
  const out: Record<string, string | null> = {};
  for (const [k, v] of formData.entries()) if (k.startsWith("role:")) out[k.slice(5)] = String(v) || null;
  return out;
}

/** The record's custom role holders, as the form and the Roles section show them. */
export async function customRoleHolders(module: StageModuleKey, id: string | null) {
  const roles = (await loadStageRoles(module)).filter((r) => !r.systemKey);
  const holders = id
    ? module === "CHANGE"
      ? await db.changeRoleHolder.findMany({ where: { changeId: id }, include: { user: { select: { id: true, name: true, email: true } } } })
      : await db.releaseRoleHolder.findMany({ where: { releaseId: id }, include: { user: { select: { id: true, name: true, email: true } } } })
    : [];
  return roles
    .map((r) => ({ id: r.id, key: r.key, name: r.name, playedBy: r.playedBy, isActive: r.isActive, holder: holders.find((h) => h.roleId === r.id)?.user ?? null }))
    .filter((r) => r.isActive || r.holder);
}
