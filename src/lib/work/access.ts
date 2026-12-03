// Access to the record that owns notes, tasks and time entries.
import type { CurrentUser } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { oneChangeWhere } from "@/lib/changes/scope";
import { oneProblemWhere } from "@/lib/problems/scope";
import { projectAccess } from "@/lib/projects/service";
import { oneReleaseWhere } from "@/lib/releases/scope";
import { MODULE_INFO, stageRights, type StageModuleKey } from "@/lib/stage-roles";
import type { Owner } from "./items";

/**
 * Notes, tasks and time on a change or release: someone whose roles on it allow editing a stage
 * from the current one on (Setup > Change roles / Release roles).
 */
async function mayWorkOnStages(user: CurrentUser, module: StageModuleKey, id: string, action: "view" | "edit") {
  if (action === "view") return true;
  const rights = await stageRights(user, module, id);
  if (!rights) return false;
  const stages = MODULE_INFO[module].stages.map((s) => s.key);
  return stages.slice(Math.max(0, stages.indexOf(rights.stage))).some((s) => rights.canEdit(s));
}

/**
 * Phase 322: whether a person may delete anyone's notes on a record, as a request's notes may be
 * deleted by whoever may delete the request (Phase 318): they may delete the record (its delete
 * scope; for a project, the project role's delete right) and work on it (ownerPathFor's edit).
 */
export async function mayDeleteAnyNote(user: CurrentUser, owner: Owner): Promise<boolean> {
  if (!(await ownerPathFor(user, owner, "edit"))) return false;
  switch (owner.kind) {
    case "problem": {
      const where = oneProblemWhere(user, "delete", owner.id);
      return Boolean(where && (await db.problem.count({ where })));
    }
    case "change": {
      const where = oneChangeWhere(user, "delete", owner.id);
      return Boolean(where && (await db.change.count({ where })));
    }
    case "release": {
      const where = oneReleaseWhere(user, "delete", owner.id);
      return Boolean(where && (await db.release.count({ where })));
    }
    case "project":
      return Boolean((await projectAccess(user, owner.id))?.projects.delete);
  }
}

/** Returns the page path of the owning record when the user may perform `action` on it. */
export async function ownerPathFor(user: CurrentUser, owner: Owner, action: "view" | "edit" = "edit"): Promise<string | null> {
  switch (owner.kind) {
    case "problem": {
      const where = oneProblemWhere(user, action, owner.id);
      const p = where ? await db.problem.findFirst({ where, select: { number: true } }) : null;
      return p ? `/problems/${p.number}` : null;
    }
    case "change": {
      const where = oneChangeWhere(user, action, owner.id);
      const c = where ? await db.change.findFirst({ where: { AND: [where, { completedAt: null }] }, select: { number: true } }) : null;
      return c && (await mayWorkOnStages(user, "CHANGE", owner.id, action)) ? `/changes/${c.number}` : null;
    }
    case "release": {
      const where = oneReleaseWhere(user, action, owner.id);
      const r = where ? await db.release.findFirst({ where: { AND: [where, { completedAt: null }] }, select: { number: true } }) : null;
      return r && (await mayWorkOnStages(user, "RELEASE", owner.id, action)) ? `/releases/${r.number}` : null;
    }
    case "project": {
      // Notes and time go with working on the project: editing it or its tasks.
      const access = await projectAccess(user, owner.id);
      const ok = access && (action === "view" || access.projects.edit || access.tasks.edit);
      return ok ? `/projects/${owner.id}` : null;
    }
  }
}
