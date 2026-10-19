"use server";

// Problem and asset life cycles (the request ones are in actions.ts).
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import * as z from "zod";
import type { ProblemStatus } from "@/generated/prisma/client";
import { audit } from "@/lib/audit";
import { requireAdmin } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { dbErrorToState, parseForm, zCheckbox, zText, type FormState } from "@/lib/form";
import { PROBLEM_LIFE_CYCLE_FIELDS } from "@/lib/problems/life-cycle";

const PROBLEM_STATUSES: ProblemStatus[] = ["OPEN", "IN_PROGRESS", "PENDING", "RESOLVED", "CLOSED", "CANCELLED"];
export type CycleModule = "problem" | "asset";

const Schema = z.object({
  name: zText(80),
  description: z.string().trim().max(500).optional().transform((v) => v || null),
  isActive: zCheckbox,
});

const path = (module: CycleModule, id?: string) => (id ? `/admin/life-cycles/${module}/${id}` : `/admin/life-cycles?module=${module}`);
const area = (module: CycleModule) => (module === "asset" ? "admin.assets" : "admin.helpdesk");

export async function saveCycle(module: CycleModule, id: string | null, _: FormState, formData: FormData): Promise<FormState> {
  const admin = await requireAdmin(area(module));
  const parsed = parseForm(Schema, formData);
  if (!parsed.ok) return parsed.state;
  let rowId: string;
  try {
    if (module === "problem") {
      const row = id ? await db.problemLifeCycle.update({ where: { id }, data: parsed.data }) : await db.problemLifeCycle.create({ data: parsed.data });
      rowId = row.id;
    } else {
      const asked = [...new Set(formData.getAll("productTypeIds").map(String))];
      const types = asked.length ? await db.productType.findMany({ where: { id: { in: asked } }, select: { id: true } }) : [];
      const data = { ...parsed.data, productTypeIds: types.map((t) => t.id) };
      const row = id ? await db.assetLifeCycle.update({ where: { id }, data }) : await db.assetLifeCycle.create({ data });
      rowId = row.id;
    }
    await audit({ actorId: admin.id, action: id ? "update" : "create", entityType: module === "problem" ? "ProblemLifeCycle" : "AssetLifeCycle", entityId: rowId, changes: parsed.data });
  } catch (err) {
    return dbErrorToState(err);
  }
  revalidatePath("/admin/life-cycles");
  if (!id) redirect(path(module, rowId));
  return { ok: true, message: "Saved." };
}

export async function deleteCycle(module: CycleModule, id: string): Promise<FormState> {
  const admin = await requireAdmin(area(module));
  if (module === "problem") await db.problemLifeCycle.delete({ where: { id } });
  else await db.assetLifeCycle.delete({ where: { id } });
  await audit({ actorId: admin.id, action: "delete", entityType: module === "problem" ? "ProblemLifeCycle" : "AssetLifeCycle", entityId: id });
  revalidatePath("/admin/life-cycles");
  redirect(path(module));
}

export async function addCycleMove(module: CycleModule, cycleId: string, _: FormState, formData: FormData): Promise<FormState> {
  const admin = await requireAdmin(area(module));
  const from = String(formData.get("from") ?? "");
  const to = String(formData.get("to") ?? "");
  const errors: Record<string, string[]> = {};
  if (!from) errors.from = ["Choose where the move starts."];
  if (!to) errors.to = ["Choose where the move ends."];
  if (from && from === to) errors.to = ["Choose a different one."];
  if (Object.keys(errors).length) return { fieldErrors: errors };
  const label = String(formData.get("label") ?? "").trim().slice(0, 60) || null;
  const askedGroups = [...new Set(formData.getAll("groupIds").map(String))];
  const groupIds = askedGroups.length ? (await db.technicianGroup.findMany({ where: { id: { in: askedGroups } }, select: { id: true } })).map((g) => g.id) : [];
  try {
    if (module === "problem") {
      if (!PROBLEM_STATUSES.includes(from as ProblemStatus) || !PROBLEM_STATUSES.includes(to as ProblemStatus)) return { error: "Choose problem statuses." };
      const requiredFields = [...new Set(formData.getAll("requiredFields").map(String))].filter((f) => f in PROBLEM_LIFE_CYCLE_FIELDS);
      const data = { label, requiredFields, groupIds, onlyAssignee: formData.get("onlyAssignee") === "on" };
      await db.problemLifeCycleTransition.upsert({
        where: { lifeCycleId_fromStatus_toStatus: { lifeCycleId: cycleId, fromStatus: from as ProblemStatus, toStatus: to as ProblemStatus } },
        create: { lifeCycleId: cycleId, fromStatus: from as ProblemStatus, toStatus: to as ProblemStatus, ...data },
        update: data,
      });
    } else {
      if ((await db.assetState.count({ where: { id: { in: [from, to] } } })) !== 2) return { error: "Choose existing asset states." };
      const data = { label, groupIds };
      await db.assetLifeCycleTransition.upsert({
        where: { lifeCycleId_fromStateId_toStateId: { lifeCycleId: cycleId, fromStateId: from, toStateId: to } },
        create: { lifeCycleId: cycleId, fromStateId: from, toStateId: to, ...data },
        update: data,
      });
    }
    await audit({ actorId: admin.id, action: "update", entityType: module === "problem" ? "ProblemLifeCycle" : "AssetLifeCycle", entityId: cycleId, changes: { move: `${from} -> ${to}`, label } });
  } catch (err) {
    return dbErrorToState(err);
  }
  revalidatePath(path(module, cycleId));
  return { ok: true, message: "Move saved." };
}

export async function removeCycleMove(module: CycleModule, cycleId: string, moveId: string): Promise<FormState> {
  const admin = await requireAdmin(area(module));
  if (module === "problem") await db.problemLifeCycleTransition.deleteMany({ where: { id: moveId, lifeCycleId: cycleId } });
  else await db.assetLifeCycleTransition.deleteMany({ where: { id: moveId, lifeCycleId: cycleId } });
  await audit({ actorId: admin.id, action: "update", entityType: module === "problem" ? "ProblemLifeCycle" : "AssetLifeCycle", entityId: cycleId, changes: { removedMove: moveId } });
  revalidatePath(path(module, cycleId));
  return { ok: true };
}
