"use server";

import { readRecordFieldInput } from "@/lib/record-fields";
import { fromLocalInput } from "@/lib/local-time";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { can, requireUser, type CurrentUser } from "@/lib/auth/session";
import { changeWhereFor, oneChangeWhere } from "@/lib/changes/scope";
import { db } from "@/lib/db";
import { formToObject, type FormState } from "@/lib/form";
import { readInvolved } from "@/lib/involved";
import { oneReleaseWhere, releaseWhereFor } from "@/lib/releases/scope";
import {
  advanceRelease,
  cancelRelease,
  createRelease,
  linkChange,
  ReleaseError,
  restoreRelease,
  saveReleaseStageNote,
  sendBackRelease,
  setReleaseStatus,
  trashRelease,
  unlinkChange,
  updateRelease,
  type ReleaseActor,
  type ReleaseInput,
} from "@/lib/releases/service";
import { RELEASE_ROLES } from "@/lib/releases/stages";
import { checkModuleFormRules } from "@/lib/form-rule-modules";
import { problemWhereFor } from "@/lib/problems/scope";
import { linkReleaseProblem, setParentRelease, unlinkReleaseProblem } from "@/lib/record-links";

const actorOf = (u: CurrentUser): ReleaseActor => ({ id: u.id, name: u.name, type: "user" });

function fail(err: unknown): FormState {
  if (err instanceof ReleaseError) return { error: err.message, fieldErrors: err.fieldErrors };
  throw err;
}

const DATE_KEYS = new Set(["scheduledStart", "scheduledEnd"]);
const FORM_KEYS = [
  "title", "description", "typeId", "impactId", "urgencyId", "priorityId", "riskId", "reasonId", "siteId", "groupId", "categoryId", "subCategoryId", "itemId",
  "servicesAffected", ...RELEASE_ROLES.map((r) => r.field), "scheduledStart", "scheduledEnd",
];
const PLAN_KEYS = ["rolloutPlan", "backoutPlan"];
const CLOSURE_KEYS = ["closureCodeId", "closureComments"];
const ASSIGN_KEYS = ["groupId", ...RELEASE_ROLES.filter((r) => r.key !== "requester").map((r) => r.field)];

function readPatch(formData: FormData, keys: string[]): Partial<ReleaseInput> {
  const raw = formToObject(formData);
  const out: Record<string, unknown> = {};
  for (const k of keys) {
    if (!(k in raw)) continue;
    const v = String(raw[k] ?? "");
    out[k] = v === "" ? null : DATE_KEYS.has(k) ? fromLocalInput(v) : v;
  }
  return out as Partial<ReleaseInput>;
}

async function guard(user: CurrentUser, id: string, action: string) {
  const where = oneReleaseWhere(user, action, id);
  return where ? db.release.findFirst({ where, select: { id: true, number: true } }) : null;
}

export async function saveRelease(id: string | null, fromChangeId: string | null, _: FormState, formData: FormData): Promise<FormState> {
  const user = await requireUser();
  // Form rules: fill-ins go into the form data, missing mandatory fields come back as errors.
  const ruleTemplate = id ? ((await db.release.findUnique({ where: { id }, select: { templateId: true } }))?.templateId ?? null) : String(formData.get("templateId") ?? "") || null;
  const ruleErrors = await checkModuleFormRules("RELEASE", ruleTemplate, !id, formData);
  if (ruleErrors) return { error: "Fill in the required fields.", fieldErrors: ruleErrors };
  const patch = readPatch(formData, FORM_KEYS);
  Object.assign(patch, await readInvolved(formData, user));
  let number: number;
  try {
    if (id) {
      if (!(await guard(user, id, "edit"))) return { error: "You cannot edit this release." };
      if (!can(user, "releases", "assign")) {
        const current = await db.release.findUniqueOrThrow({ where: { id } });
        if (ASSIGN_KEYS.some((k) => k in patch && (patch as Record<string, unknown>)[k] !== (current as Record<string, unknown>)[k])) {
          return { error: "You cannot change who works on this release." };
        }
      }
      number = (await updateRelease(id, patch, actorOf(user), { custom: readRecordFieldInput(formData) })).number;
    } else {
      if (!can(user, "releases", "create")) return { error: "You cannot create releases." };
      if (fromChangeId) {
        const w = oneChangeWhere(user, "view", fromChangeId);
        if (!w || !(await db.change.findFirst({ where: w, select: { id: true } }))) fromChangeId = null;
      }
      const templateId = String(formData.get("templateId") ?? "") || undefined;
      number = (await createRelease({ ...patch, title: String(patch.title ?? "") }, actorOf(user), { fromChangeId: fromChangeId ?? undefined, templateId, custom: readRecordFieldInput(formData) })).number;
    }
  } catch (err) {
    return fail(err);
  }
  revalidatePath("/releases");
  redirect(`/releases/${number}`);
}

async function simple(id: string, fn: (user: CurrentUser) => Promise<unknown>, message: string): Promise<FormState> {
  const user = await requireUser();
  const r = await guard(user, id, "edit");
  if (!r) return { error: "You cannot edit this release." };
  try {
    await fn(user);
  } catch (err) {
    return fail(err);
  }
  revalidatePath(`/releases/${r.number}`);
  return { ok: true, message };
}

export async function saveReleasePlan(id: string, _: FormState, formData: FormData) {
  return simple(id, (u) => updateRelease(id, readPatch(formData, PLAN_KEYS), actorOf(u)), "Plan saved.");
}

export async function saveReleaseClosure(id: string, _: FormState, formData: FormData) {
  return simple(id, (u) => updateRelease(id, readPatch(formData, CLOSURE_KEYS), actorOf(u)), "Saved.");
}

export async function saveReleaseNote(id: string, stage: string, _: FormState, formData: FormData) {
  return simple(id, (u) => saveReleaseStageNote(id, stage, String(formData.get("note") ?? ""), actorOf(u)), "Saved.");
}

export async function setReleaseStatusAction(id: string, _: FormState, formData: FormData): Promise<FormState> {
  const user = await requireUser();
  const statusId = String(formData.get("statusId") ?? "");
  const status = await db.stageStatus.findUnique({ where: { id: statusId }, select: { systemKey: true } });
  if ((status?.systemKey === "closure.completed" || status?.systemKey === "closure.cancelled") && !can(user, "releases", "close")) {
    return { error: "You cannot close releases." };
  }
  return simple(id, (u) => setReleaseStatus(id, statusId, String(formData.get("comment") ?? "").trim() || null, actorOf(u)), "Status updated.");
}

export async function advanceReleaseAction(id: string, _: FormState, formData: FormData) {
  return simple(id, (u) => advanceRelease(id, String(formData.get("comment") ?? "").trim() || null, actorOf(u)), "Moved to the next stage.");
}

export async function sendBackReleaseAction(id: string, _: FormState, formData: FormData) {
  return simple(id, (u) => sendBackRelease(id, String(formData.get("target") ?? ""), String(formData.get("comment") ?? ""), actorOf(u)), "Sent back.");
}

export async function cancelReleaseAction(id: string, _: FormState, formData: FormData): Promise<FormState> {
  const user = await requireUser();
  if (!can(user, "releases", "close")) return { error: "You cannot cancel releases." };
  return simple(id, (u) => cancelRelease(id, String(formData.get("comment") ?? ""), actorOf(u)), "Release cancelled.");
}

export async function linkChangeAction(id: string, _: FormState, formData: FormData): Promise<FormState> {
  const user = await requireUser();
  const m = String(formData.get("change") ?? "").match(/(\d+)\s*$/);
  if (!m) return { fieldErrors: { change: ["Enter a change number, such as CH-4."] } };
  const scope = changeWhereFor(user, "view");
  const change = scope ? await db.change.findFirst({ where: { AND: [scope, { number: Number(m[1]) }] }, select: { id: true } }) : null;
  if (!change) return { fieldErrors: { change: ["No change with that number that you can see."] } };
  return simple(id, (u) => linkChange(id, change.id, actorOf(u)), "Change linked.");
}

export async function unlinkChangeAction(id: string, changeId: string): Promise<FormState> {
  return simple(id, (u) => unlinkChange(id, changeId, actorOf(u)), "Change unlinked.");
}

export async function trashReleaseAction(id: string): Promise<FormState> {
  const user = await requireUser();
  if (!(await guard(user, id, "delete"))) return { error: "You cannot delete this release." };
  await trashRelease(id, actorOf(user));
  revalidatePath("/releases");
  redirect("/releases");
}

export async function restoreReleaseAction(id: string): Promise<FormState> {
  const user = await requireUser();
  const scope = releaseWhereFor(user, "delete");
  const r = scope ? await db.release.findFirst({ where: { ...scope, isDeleted: true, id }, select: { number: true } }) : null;
  if (!r) return { error: "You cannot restore this release." };
  await restoreRelease(id, actorOf(user));
  revalidatePath("/releases");
  redirect(`/releases/${r.number}`);
}

// Phase 35: sub releases and problems ------------------------------------------------------

const trailing = (input: string) => {
  const m = input.trim().match(/(\d+)\s*$/);
  return m ? Number(m[1]) : null;
};

export async function setParentReleaseAction(id: string, _: FormState, formData: FormData): Promise<FormState> {
  const raw = String(formData.get("parent") ?? "").trim();
  if (!raw) return simple(id, (u) => setParentRelease(id, null, actorOf(u)), "Removed from the parent release.");
  const number = trailing(raw);
  if (!number) return { fieldErrors: { parent: ["Enter a release number, such as RE-2."] } };
  const user = await requireUser();
  const scope = releaseWhereFor(user, "view");
  const parent = scope ? await db.release.findFirst({ where: { AND: [scope, { number, isDeleted: false }] }, select: { id: true } }) : null;
  if (!parent) return { fieldErrors: { parent: ["No release with that number that you can see."] } };
  return simple(id, (u) => setParentRelease(id, parent.id, actorOf(u)), "Parent release set.");
}

export async function removeParentReleaseAction(id: string): Promise<FormState> {
  return simple(id, (u) => setParentRelease(id, null, actorOf(u)), "Removed from the parent release.");
}

export async function addSubReleaseAction(id: string, _: FormState, formData: FormData): Promise<FormState> {
  const number = trailing(String(formData.get("sub") ?? ""));
  if (!number) return { fieldErrors: { sub: ["Enter a release number, such as RE-2."] } };
  const user = await requireUser();
  // Moving another release under this one edits that release too.
  const scope = releaseWhereFor(user, "edit");
  const sub = scope ? await db.release.findFirst({ where: { AND: [scope, { number, isDeleted: false }] }, select: { id: true } }) : null;
  if (!sub) return { fieldErrors: { sub: ["No release with that number that you can edit."] } };
  return simple(id, (u) => setParentRelease(sub.id, id, actorOf(u)), "Sub release added.");
}

export async function removeSubReleaseAction(id: string, subId: string): Promise<FormState> {
  const user = await requireUser();
  if (!(await guard(user, subId, "edit"))) return { error: "You cannot edit that release." };
  return simple(id, (u) => setParentRelease(subId, null, actorOf(u)), "Sub release removed.");
}

export async function linkReleaseProblemAction(id: string, _: FormState, formData: FormData): Promise<FormState> {
  const number = trailing(String(formData.get("problem") ?? ""));
  if (!number) return { fieldErrors: { problem: ["Enter a problem number, such as PB-3."] } };
  const kind = formData.get("kind") === "CAUSED" ? "CAUSED" : "INITIATED";
  const user = await requireUser();
  const scope = problemWhereFor(user, "view");
  const problem = scope ? await db.problem.findFirst({ where: { AND: [scope, { number, isDeleted: false }] }, select: { id: true } }) : null;
  if (!problem) return { fieldErrors: { problem: ["No problem with that number that you can see."] } };
  return simple(id, (u) => linkReleaseProblem(id, problem.id, kind, actorOf(u)), "Problem linked.");
}

export async function unlinkReleaseProblemAction(id: string, problemId: string): Promise<FormState> {
  return simple(id, (u) => unlinkReleaseProblem(id, problemId, actorOf(u)), "Problem unlinked.");
}
