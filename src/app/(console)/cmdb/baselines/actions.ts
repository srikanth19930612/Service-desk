"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireUser, type CurrentUser } from "@/lib/auth/session";
import {
  baselineConfigWhereFor,
  canManageBaselines,
  captureBaseline,
  deleteConfiguration,
  MAX_CONDITIONS,
  previewFor,
  saveConfiguration,
  setBaselineCreation,
  type ConfigInput,
  type PreviewRow,
} from "@/lib/cmdb/baselines";
import { businessViewWhereFor } from "@/lib/cmdb/business-views";
import { CmdbError, type CmdbActor } from "@/lib/cmdb/service";
import { db } from "@/lib/db";
import type { FormState } from "@/lib/form";

const actorOf = (u: CurrentUser): CmdbActor => ({ id: u.id, name: u.name, type: "user" });
const LIST = "/cmdb/baselines";
const text = (formData: FormData, key: string) => String(formData.get(key) ?? "").trim();

function fail(err: unknown): NonNullable<FormState> {
  if (err instanceof CmdbError) return { error: err.message, fieldErrors: err.fieldErrors };
  throw err;
}

/** The configuration, when the person may see it. */
async function visibleConfig(user: CurrentUser, id: string) {
  const where = baselineConfigWhereFor(user);
  return where ? db.baselineConfiguration.findFirst({ where: { AND: [where, { id }] }, select: { id: true } }) : null;
}

/** The form's fields: blocks are numbered cond.0 … cond.9; empty blocks are left out. */
function readForm(formData: FormData): ConfigInput {
  const kind = text(formData, "kind") === "BUSINESS_VIEW" ? "BUSINESS_VIEW" : "CONFIGURATION";
  const conditions: NonNullable<ConfigInput["conditions"]> = [];
  for (let i = 0; i < MAX_CONDITIONS; i++) {
    const ciTypeId = text(formData, `cond.${i}.ciTypeId`);
    const stateId = text(formData, `cond.${i}.stateId`);
    const siteId = text(formData, `cond.${i}.siteId`);
    const nameContains = text(formData, `cond.${i}.nameContains`);
    if (!formData.has(`cond.${i}.ciTypeId`)) continue;
    // A block with only a type left blank still counts, so the form can say which is missing.
    conditions.push({ ciTypeId, stateId: stateId || null, siteId: siteId || null, nameContains: nameContains || null });
  }
  return { name: text(formData, "name"), description: text(formData, "description"), kind, conditions, businessViewId: text(formData, "businessViewId") || null };
}

export async function saveConfigAction(id: string | null, _: FormState, formData: FormData): Promise<FormState> {
  const user = await requireUser();
  if (!canManageBaselines(user) || (id && !(await visibleConfig(user, id)))) return { error: "You cannot change baseline configurations." };
  let saved: string;
  try {
    saved = (await saveConfiguration(user, id, readForm(formData), actorOf(user))).id;
  } catch (err) {
    return fail(err);
  }
  revalidatePath(LIST);
  redirect(`${LIST}/${saved}`);
}

export type Preview = { rows: PreviewRow[]; note?: string } | { error: string };

/** "Preview CIs" on the form: what the unsaved choices cover, of the CIs the person can see. */
export async function previewConfigAction(formData: FormData): Promise<Preview> {
  const user = await requireUser();
  if (!canManageBaselines(user)) return { error: "You cannot change baseline configurations." };
  const input = readForm(formData);
  if (input.kind === "BUSINESS_VIEW") {
    const where = businessViewWhereFor(user);
    const view = input.businessViewId && where ? await db.businessView.findFirst({ where: { AND: [where, { id: input.businessViewId }] }, select: { baseCiId: true, expanded: true } }) : null;
    if (!view) return { error: "Choose a business view first." };
    return { rows: await previewFor(user, { kind: "BUSINESS_VIEW", conditions: [], businessView: view }) };
  }
  const blocks = (input.conditions ?? []).filter((c) => c.ciTypeId);
  if (!blocks.length) return { error: "Choose a CI type first." };
  return { rows: await previewFor(user, { kind: "CONFIGURATION", conditions: blocks, businessView: null }), note: "Counts are of the CIs you can see." };
}

/** The Baseline creation switch. */
export async function setCreationAction(id: string, on: boolean): Promise<FormState> {
  const user = await requireUser();
  if (!canManageBaselines(user) || !(await visibleConfig(user, id))) return { error: "You cannot change this configuration." };
  try {
    await setBaselineCreation(id, on, actorOf(user));
  } catch (err) {
    return fail(err);
  }
  revalidatePath(LIST);
  revalidatePath(`${LIST}/${id}`);
  return { ok: true, message: on ? "Baseline creation turned on." : "Baseline creation turned off." };
}

export async function deleteConfigAction(id: string): Promise<FormState> {
  const user = await requireUser();
  if (!canManageBaselines(user) || !(await visibleConfig(user, id))) return { error: "You cannot delete this configuration." };
  try {
    await deleteConfiguration(id, actorOf(user));
  } catch (err) {
    return fail(err);
  }
  revalidatePath(LIST);
  redirect(LIST);
}

/** Create Baseline: captures the CIs now and opens the new baseline. */
export async function createBaselineAction(configId: string, _: FormState, formData: FormData): Promise<FormState> {
  const user = await requireUser();
  if (!canManageBaselines(user) || !(await visibleConfig(user, configId))) return { error: "You cannot take baselines of this configuration." };
  let version: number;
  try {
    version = (await captureBaseline(configId, { name: text(formData, "name"), description: text(formData, "description") }, actorOf(user))).version;
  } catch (err) {
    return fail(err);
  }
  revalidatePath(LIST);
  revalidatePath(`${LIST}/${configId}`);
  redirect(`${LIST}/${configId}/versions/${version}`);
}
