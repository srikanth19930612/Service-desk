// Phase 146: projects in the import wizard, as the reference's Import Project(s). Its column
// names are read as the reference writes them. A row whose Project ID
// is the number of an existing project updates that project (only the cells filled in); any
// other row adds a project with the next number. Actual hours and cost come from the work
// logged, and Created By, Created Time and Deleted Time are the desk's own, so those columns are
// not read.
import { DateTime } from "luxon";
import type { Prisma } from "@/generated/prisma/client";
import { db } from "@/lib/db";
import { defaultProjectStatusId, managerRoleId } from "@/lib/projects/service";
import { appTimeZone } from "@/lib/time";

type Tx = Prisma.TransactionClient;
export type ProjectImportRow = { line: number; label: string; existing: boolean; errors: string[]; apply: (tx: Tx) => Promise<void> };

export const PROJECT_IMPORT_COLUMNS = [
  "project id",
  "title",
  "description",
  "project code",
  "project requester",
  "owner",
  "priority",
  "status",
  "project type",
  "scheduled start time",
  "scheduled end time",
  "actual start time",
  "actual end time",
  "estimated hours",
  "estimated cost",
  "projected end time",
  "percentage completion",
  "site",
  "department",
  "project template",
] as const;

export const PROJECT_IMPORT_SAMPLE =
  "Project ID,Title,Description,Project Code,Project Requester,Owner,Priority,Status,Project Type,Scheduled Start Time,Scheduled End Time,Actual Start Time,Actual End Time,Estimated Hours,Estimated Cost,Projected End Time,Percentage Completion,Site,Department,Project Template\n" +
  ",Office move,Move the team to the new floor,MOVE-1,someone@example.com,Ravi Kumar,High,Open,,2027-01-04,2027-02-26,,,120,5000,,0,,,";

/** Comparable form of a name: "On hold", "Onhold" and "ON-HOLD" are the same status. */
const key = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, "");
const byName = <T extends { name: string }>(rows: T[], name: string) => rows.find((r) => key(r.name) === key(name));
/** The reference writes "N/A" or "-" for an empty cell. */
const blank = (v: string | undefined) => !v || ["n/a", "na", "-", "--"].includes(v.trim().toLowerCase());
const cell = (r: Record<string, string>, k: string) => (blank(r[k]) ? "" : r[k].trim());

/** A calendar date ("2027-01-04", a time after it is ignored), saved as the date fields are. */
function readDay(v: string): Date | null {
  const m = /^(\d{4}-\d{2}-\d{2})(?:[ T]\d{1,2}:\d{2}(?::\d{2})?)?$/.exec(v);
  if (!m) return null;
  const d = new Date(`${m[1]}T00:00:00Z`);
  return Number.isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== m[1] ? null : d;
}
/** A moment ("2027-01-04 09:30", seconds optional, or a date for its midnight), in the desk's zone. */
function readMoment(v: string): Date | null {
  for (const f of ["yyyy-MM-dd HH:mm:ss", "yyyy-MM-dd HH:mm", "yyyy-MM-dd"]) {
    const d = DateTime.fromFormat(v, f, { zone: appTimeZone() });
    if (d.isValid) return d.toJSDate();
  }
  return null;
}

export async function validateProjectRows(records: Record<string, string>[], ctx: { actorId: string; fileName: string }): Promise<ProjectImportRow[]> {
  const numbers = records.map((r) => Number((cell(r, "projectid").match(/\d+/) ?? [""])[0])).filter((n) => Number.isInteger(n) && n > 0);
  const [existing, users, priorities, statuses, types, sites, departments, templates] = await Promise.all([
    db.project.findMany({ where: { number: { in: numbers }, isDeleted: false }, select: { id: true, number: true, title: true, startDate: true, endDate: true } }),
    db.user.findMany({ where: { isActive: true }, select: { id: true, name: true, email: true, userType: true } }),
    db.priority.findMany({ select: { id: true, name: true } }),
    db.projectStatus.findMany({ where: { isActive: true }, select: { id: true, name: true } }),
    db.projectType.findMany({ where: { isActive: true }, select: { id: true, name: true } }),
    db.site.findMany({ select: { id: true, name: true } }),
    db.department.findMany({ select: { id: true, name: true } }),
    db.projectTemplate.findMany({ where: { isActive: true }, select: { id: true, name: true } }),
  ]);
  const person = (v: string) => {
    const k = v.toLowerCase();
    const hits = users.filter((u) => u.email.toLowerCase() === k || u.name.toLowerCase() === k);
    return hits.length === 1 ? hits[0] : hits.find((u) => u.email.toLowerCase() === k) ?? (hits.length ? "many" : null);
  };

  return records.map((r, i) => {
    const errors: string[] = [];
    const idCell = cell(r, "projectid");
    const number = Number((idCell.match(/\d+/) ?? [""])[0]);
    const found = idCell ? existing.find((p) => p.number === number) : undefined;
    const title = cell(r, "title").slice(0, 200);
    if (!title && !found) errors.push("A title is needed.");

    const look = <T extends { name: string }>(col: string, rows: T[], what: string) => {
      const v = cell(r, col);
      if (!v) return undefined;
      const hit = byName(rows, v);
      if (!hit) errors.push(`No ${what} called "${v}".`);
      return hit;
    };
    const priority = look("priority", priorities, "priority");
    const status = look("status", statuses, "project status");
    const type = look("projecttype", types, "project type");
    const site = look("site", sites, "site");
    const department = look("department", departments, "department");
    const template = look("projecttemplate", templates, "project template");

    const who = (col: string, label: string, technician: boolean) => {
      const v = cell(r, col);
      if (!v) return undefined;
      const u = person(v);
      if (u === "many") errors.push(`More than one user is called "${v}"; use the email address.`);
      else if (!u) errors.push(`No user "${v}" for the ${label}.`);
      else if (technician && u.userType !== "TECHNICIAN") errors.push(`The ${label} "${v}" is not a technician.`);
      return u && u !== "many" ? u : undefined;
    };
    const requester = who("projectrequester", "requester", false);
    const owner = who("owner", "owner", true);

    const date = (col: string, label: string, read: (v: string) => Date | null) => {
      const v = cell(r, col);
      if (!v) return undefined;
      const d = read(v);
      if (!d) errors.push(`Write the ${label} as YYYY-MM-DD.`);
      return d ?? undefined;
    };
    const startDate = date("scheduledstarttime", "scheduled start", readDay);
    const endDate = date("scheduledendtime", "scheduled end", readDay);
    const actualStart = date("actualstarttime", "actual start", readMoment);
    const actualEnd = date("actualendtime", "actual end", readMoment);
    const projectedEnd = date("projectedendtime", "projected end", readDay);
    const start = startDate ?? found?.startDate;
    const end = endDate ?? found?.endDate;
    if (start && end && end < start) errors.push("The scheduled end is before the start.");
    if (actualStart && actualEnd && actualEnd < actualStart) errors.push("The actual end is before the start.");

    const num = (col: string, label: string, max: number, whole: boolean) => {
      const v = cell(r, col).replace(/,/g, "");
      if (!v) return undefined;
      const n = Number(v);
      if (!Number.isFinite(n) || n < 0 || n > max || (whole && !Number.isInteger(n))) errors.push(`The ${label} must be a ${whole ? "whole " : ""}number from 0 to ${max.toLocaleString("en")}.`);
      return Number.isFinite(n) ? n : undefined;
    };
    const estimatedHours = num("estimatedhours", "estimated hours", 1_000_000, true);
    const estimatedCost = num("estimatedcost", "estimated cost", 1_000_000_000_000, false);
    const percentComplete = num("percentagecompletion", "percentage completion", 100, true);

    const data = {
      ...(title ? { title } : {}),
      ...(cell(r, "description") ? { description: cell(r, "description").slice(0, 20_000) } : {}),
      ...(cell(r, "projectcode") ? { code: cell(r, "projectcode").slice(0, 60) } : {}),
      ...(requester ? { requesterId: requester.id } : {}),
      ...(owner ? { ownerId: owner.id } : {}),
      ...(priority ? { priorityId: priority.id } : {}),
      ...(status ? { statusId: status.id } : {}),
      ...(type ? { typeId: type.id } : {}),
      ...(site ? { siteId: site.id } : {}),
      ...(department ? { departmentId: department.id } : {}),
      ...(template ? { templateId: template.id } : {}),
      ...(startDate ? { startDate } : {}),
      ...(endDate ? { endDate } : {}),
      ...(actualStart ? { actualStart } : {}),
      ...(actualEnd ? { actualEnd } : {}),
      ...(projectedEnd ? { projectedEnd } : {}),
      ...(estimatedHours !== undefined ? { estimatedHours } : {}),
      ...(estimatedCost !== undefined ? { estimatedCost } : {}),
      ...(percentComplete !== undefined ? { percentComplete } : {}),
    };
    const detail = `Imported from ${ctx.fileName.slice(0, 200)}.`;
    const log = (tx: Tx, id: string, action: string) => tx.auditLog.create({ data: { actorId: ctx.actorId, actorType: "user", action, entityType: "Project", entityId: id, changes: { detail } } });
    const manager = (tx: Tx, projectId: string, userId: string) =>
      managerRoleId(tx).then((roleId) => tx.projectMember.upsert({ where: { projectId_userId: { projectId, userId } }, update: { roleId, isActive: true }, create: { projectId, userId, roleId } }));

    return {
      line: i + 2,
      label: found ? `${found.title} (#${found.number})` : title,
      existing: Boolean(found),
      errors,
      apply: async (tx) => {
        if (found) {
          await tx.project.update({ where: { id: found.id }, data });
          if (owner) await manager(tx, found.id, owner.id);
          await log(tx, found.id, "project.updated");
          return;
        }
        const [{ nextval }] = await tx.$queryRaw<{ nextval: bigint }[]>`SELECT nextval('project_number_seq')`;
        const ownerId = owner?.id ?? ctx.actorId;
        const p = await tx.project.create({
          data: { ...data, title, statusId: status?.id ?? (await defaultProjectStatusId(tx)), ownerId, number: Number(nextval), createdById: ctx.actorId },
        });
        await manager(tx, p.id, ownerId);
        await log(tx, p.id, "project.created");
      },
    };
  });
}
