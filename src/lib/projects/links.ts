// Requests and changes associated with a project (the reference's "Associations" tab).
// Callers check that the person may edit the project; the record must be one they can see.
import type { CurrentUser } from "@/lib/auth/user-context";
import { changeWhereFor } from "@/lib/changes/scope";
import { db } from "@/lib/db";
import { requestWhereFor } from "@/lib/requests/scope";
import { ProjectError } from "./service";

const audit = (projectId: string, actorId: string, action: string, detail: string) =>
  db.auditLog.create({ data: { actorId, actorType: "user", action, entityType: "Project", entityId: projectId, changes: { detail } } });

export async function linkToProject(projectId: string, kind: "request" | "change", number: number, user: CurrentUser) {
  if (!Number.isInteger(number) || number < 1) throw new ProjectError("Enter a number.", { number: ["Enter a number."] });
  if (kind === "request") {
    const scope = requestWhereFor(user, "view");
    const r = scope ? await db.request.findFirst({ where: { AND: [scope, { number }] }, select: { id: true } }) : null;
    if (!r) throw new ProjectError("No request with that number that you can see.", { number: ["Not found."] });
    await db.projectRequest.upsert({ where: { projectId_requestId: { projectId, requestId: r.id } }, update: {}, create: { projectId, requestId: r.id } });
  } else {
    const scope = changeWhereFor(user, "view");
    const c = scope ? await db.change.findFirst({ where: { AND: [scope, { number }] }, select: { id: true } }) : null;
    if (!c) throw new ProjectError("No change with that number that you can see.", { number: ["Not found."] });
    await db.projectChange.upsert({ where: { projectId_changeId: { projectId, changeId: c.id } }, update: {}, create: { projectId, changeId: c.id } });
  }
  await audit(projectId, user.id, "project.linked", `${kind} #${number}`);
}

export async function unlinkFromProject(projectId: string, kind: "request" | "change", id: string, actorId: string) {
  if (kind === "request") await db.projectRequest.deleteMany({ where: { projectId, requestId: id } });
  else await db.projectChange.deleteMany({ where: { projectId, changeId: id } });
  await audit(projectId, actorId, "project.unlinked", kind);
}
