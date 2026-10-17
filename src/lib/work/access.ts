// Access to the record that owns notes, tasks and time entries.
import type { CurrentUser } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { oneChangeWhere } from "@/lib/changes/scope";
import { oneProblemWhere } from "@/lib/problems/scope";
import { projectWhereFor } from "@/lib/projects/service";
import { oneReleaseWhere } from "@/lib/releases/scope";
import type { Owner } from "./items";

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
      return c ? `/changes/${c.number}` : null;
    }
    case "release": {
      const where = oneReleaseWhere(user, action, owner.id);
      const r = where ? await db.release.findFirst({ where: { AND: [where, { completedAt: null }] }, select: { number: true } }) : null;
      return r ? `/releases/${r.number}` : null;
    }
    case "project": {
      const where = projectWhereFor(user, action);
      const p = where ? await db.project.findFirst({ where: { AND: [where, { id: owner.id }] }, select: { id: true } }) : null;
      return p ? `/projects/${p.id}` : null;
    }
  }
}
