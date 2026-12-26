"use server";

import { revalidatePath } from "next/cache";
import { audit } from "@/lib/audit";
import { requireAdmin } from "@/lib/auth/session";
import { CHANGE_STAGE_FIELDS, PROBLEM_CLOSE_FIELDS, RELEASE_STAGE_FIELDS, REQUEST_CLOSE_FIELDS } from "@/lib/closure-rules";
import type { FormState } from "@/lib/form";
import { getSetting, saveSetting } from "@/lib/settings";
import { TASK_CLOSE_KEYS } from "@/lib/tasks/fields";

const on = (f: FormData, k: string) => f.get(k) === "on";
/** Ticked values of a checkbox list, kept only when they are known keys. */
const picked = (f: FormData, name: string, allowed: (k: string) => boolean) => [...new Set(f.getAll(name).map(String))].filter(allowed);

export type ClosureModule = "request" | "problem" | "change" | "release" | "purchase" | "task";

export async function saveClosureRules(module: ClosureModule, _: FormState, formData: FormData): Promise<FormState> {
  const admin = await requireAdmin(module === "purchase" ? "admin.assets" : "admin.helpdesk");
  const rules = await getSetting("closureRules");
  if (module === "request") {
    const known = new Set(REQUEST_CLOSE_FIELDS.map((f) => f.key));
    rules.request = {
      requiredFields: picked(formData, "requiredFields", (k) => known.has(k) || /^cf\.[a-z][a-z0-9_]{0,39}$/.test(k)),
      checklistsDone: on(formData, "checklistsDone"),
      childrenClosed: on(formData, "childrenClosed"),
      confirmAcknowledgement: on(formData, "confirmAcknowledgement"),
      requireClosureComments: on(formData, "requireClosureComments"),
      rca: (["NONE", "INCIDENT", "ALL"] as const).find((v) => v === formData.get("rca")) ?? "NONE",
      autoComplete: (["NONE", "RESOLVED", "CLOSED"] as const).find((v) => v === formData.get("autoComplete")) ?? "NONE",
      autoCompleteWhen: (["TASKS", "CHECKLISTS", "BOTH"] as const).find((v) => v === formData.get("autoCompleteWhen")) ?? "TASKS",
    };
  } else if (module === "problem") {
    const known = new Set(PROBLEM_CLOSE_FIELDS.map((f) => f.key));
    rules.problem = {
      requiredFields: picked(formData, "requiredFields", (k) => known.has(k)),
      tasksClosed: on(formData, "tasksClosed"),
      needChange: on(formData, "needChange"),
      changesClosed: on(formData, "changesClosed"),
      needRequest: on(formData, "needRequest"),
      approvalsApproved: false,
      requireClosureComments: on(formData, "requireClosureComments"),
    };
  } else if (module === "change" || module === "release") {
    const stages = module === "change" ? CHANGE_STAGE_FIELDS : RELEASE_STAGE_FIELDS;
    const next: Record<string, { fields: string[]; tasksDone: boolean; approvalsApproved: boolean }> = {};
    for (const [stage, fields] of Object.entries(stages)) {
      const keys = new Set(fields.map((f) => f.key));
      next[stage] = { fields: picked(formData, `stage.${stage}`, (k) => keys.has(k)), tasksDone: true, approvalsApproved: false };
    }
    rules[module] = next;
  } else if (module === "purchase") {
    rules.purchase = { requiredFields: picked(formData, "requiredFields", (k) => ["requiredBy", "costCenter", "glCode"].includes(k)) as ("requiredBy" | "costCenter" | "glCode")[] };
  } else {
    rules.task = { requiredFields: picked(formData, "requiredFields", (k) => (TASK_CLOSE_KEYS as readonly string[]).includes(k)) };
  }
  await saveSetting("closureRules", rules);
  await audit({ actorId: admin.id, action: "update", entityType: "Setting.closureRules", changes: { module, rules: rules[module] } as object });
  revalidatePath("/admin/closure-rules");
  return { ok: true, message: "Closure rules saved." };
}
