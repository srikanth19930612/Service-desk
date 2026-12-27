"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import * as z from "zod";
import { audit } from "@/lib/audit";
import { requireAdmin } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { dbErrorToState, formToObject, type FormState } from "@/lib/form";
import { ApprovalConfigSchema, parseQuestions, questionProblem, QuestionsSchema, TaskTemplatesSchema, tidyQuestions } from "@/lib/requests/catalog";
import { logPii, questionPiiChanges } from "@/lib/privacy/pii-log";
import { parseFieldConfig, TEMPLATE_FIELDS, type FieldConfig } from "@/lib/requests/form-fields";
import { Prisma } from "@/generated/prisma/client";
import { DEFAULT_FORM_LAYOUT, DEFAULT_REQUESTER_LAYOUT, formLayoutToSave, parseFormLayout, parseRequesterLayout, readTextBlocks, requesterLayoutToSave } from "@/lib/requests/form-layout";
import { readHelpCard } from "@/lib/requests/template-help";
import { withUnlistedFieldConfig, withUnlistedPlacements } from "@/lib/requests/template-kept";
import { createDesignerField, DesignerFieldError } from "@/lib/designer-field";

const TemplateSchema = z.object({
  name: z.string().trim().min(1, { error: "Required." }).max(200),
  description: z.string().trim().max(2000).nullable(),
  kind: z.enum(["INCIDENT", "SERVICE_REQUEST"]),
  isDefault: z.boolean(),
  showToRequester: z.boolean(),
  isActive: z.boolean(),
  editorField: z.enum(["off", "optional", "required"]),
});

export async function saveTemplate(id: string | null, _: FormState, formData: FormData): Promise<FormState> {
  const admin = await requireAdmin("admin.templates");
  const raw = formToObject(formData);
  const parsed = TemplateSchema.safeParse({
    name: raw.name,
    description: String(raw.description ?? "") || null,
    kind: raw.kind,
    isDefault: raw.isDefault === "on",
    showToRequester: raw.showToRequester === "on",
    isActive: raw.isActive === "on",
    editorField: ["optional", "required"].includes(String(raw.editorField)) ? raw.editorField : "off",
  });
  if (!parsed.success) return { fieldErrors: z.flattenError(parsed.error).fieldErrors as Record<string, string[]> };

  // Service catalog parts (posted as JSON by the client editors).
  const json = (key: string) => {
    try {
      return JSON.parse(String(raw[key] ?? "[]"));
    } catch {
      return undefined;
    }
  };
  const list = (key: string) => {
    const v = raw[key];
    return (Array.isArray(v) ? v : v ? [v] : []).map(String).filter(Boolean);
  };
  const questions = QuestionsSchema.safeParse(json("questions"));
  const approvalConfig = ApprovalConfigSchema.safeParse(json("approvalConfig"));
  const taskTemplates = TaskTemplatesSchema.safeParse(json("taskTemplates"));
  const catalogErrors: Record<string, string[]> = {};
  if (!questions.success) catalogErrors.questions = ["Every question needs a label; choice questions need choices."];
  if (!approvalConfig.success) catalogErrors.approvalConfig = ["Every approval stage needs at least one approver."];
  if (!taskTemplates.success) catalogErrors.taskTemplates = ["Every task needs a title."];
  if (questions.success && questions.data.some((q) => (q.type === "SELECT" || q.type === "MULTI") && !q.options?.length)) {
    catalogErrors.questions = ["Choice questions need at least one choice."];
  }
  const unreachable = questions.success ? questionProblem(questions.data) : null;
  if (unreachable) catalogErrors.questions = [unreachable];
  const costRaw = String(raw.cost ?? "").trim();
  const cost = costRaw ? Number(costRaw) : null;
  if (cost !== null && (!Number.isFinite(cost) || cost < 0)) catalogErrors.cost = ["Enter a positive amount."];
  if (Object.keys(catalogErrors).length) return { error: "Check the service catalog section.", fieldErrors: catalogErrors };
  const catalog = {
    serviceCategoryId: String(raw.serviceCategoryId ?? "") || null,
    questions: tidyQuestions(questions.data!),
    approvalConfig: approvalConfig.data!,
    taskTemplates: taskTemplates.data!,
    visibility: { userGroupIds: list("visUserGroups"), siteIds: list("visSites"), departmentIds: list("visDepartments"), customerIds: list("visCustomers") },
    cost,
    costNote: String(raw.costNote ?? "").trim() || null,
  };

  const defaults: Record<string, string> = {};
  const fieldConfig: FieldConfig = {};
  for (const f of TEMPLATE_FIELDS) {
    const v = raw[`default_${f.key}`];
    if (typeof v === "string" && v.trim()) defaults[f.key] = v.trim();
    const hidden = raw[`hide_${f.key}`] === "on";
    const required = raw[`req_${f.key}`] === "on";
    if (hidden || required) fieldConfig[f.key] = { hidden, required };
  }
  const subject = String(raw.default_subject ?? "").trim();
  if (subject) defaults.subject = subject;

  // Additional fields: hide or make mandatory per template, stored as cf.<key>.
  const errors: Record<string, string[]> = {};
  for (const f of await db.customField.findMany({ where: { isActive: true }, select: { key: true } })) {
    const key = `cf.${f.key}`;
    const hidden = raw[`hide_${key}`] === "on";
    const required = raw[`req_${key}`] === "on";
    if (hidden && required) errors[`req_${key}`] = ["A hidden additional field cannot be mandatory."];
    else if (hidden || required) fieldConfig[key] = { hidden, required };
  }

  // Hidden + required only works with a default value.
  for (const [key, c] of Object.entries(fieldConfig)) {
    if (c.hidden && c.required && !defaults[key]) errors[`req_${key}`] = ["A hidden required field needs a default value."];
  }
  if (Object.keys(errors).length) return { error: "A hidden field can only be required when it has a default value.", fieldErrors: errors };

  // The form layout (designer); the standard form is stored as none, and a form without the designer keeps it.
  const posted = (name: string) => (typeof raw[name] === "string" ? (raw[name] as string) : null);
  // The additional fields the designers listed, each placeable on its own.
  const customKeys = (await db.customField.findMany({ where: { isActive: true }, select: { key: true } })).map((f) => f.key);
  // Phase 287: what the page did not list (additional fields switched off) is carried over from the
  // stored template: their settings, and their places in the layouts unless a layout is reset.
  const stored = id ? await db.requestTemplate.findUnique({ where: { id }, select: { fieldConfig: true, formLayout: true, requesterLayout: true } }) : null;
  Object.assign(fieldConfig, withUnlistedFieldConfig({ ...fieldConfig }, parseFieldConfig(stored?.fieldConfig), customKeys));
  // Phase 361: the text blocks each designer posted (its rows name them by their text field), and the
  // help card. Text too long, a block with no section or half a card stops the save: nothing is cut short.
  const textIds = (prefix: "f" | "r") => Object.keys(raw).flatMap((name) => (name.startsWith(`${prefix}body_text.`) ? [name.slice(`${prefix}body_text.`.length)] : []));
  // A layout put back to the standard one takes its text blocks with it, so those are not read.
  const formTexts = readTextBlocks(posted, "f", posted("resetLayout") === "on" ? [] : textIds("f"));
  const viewTexts = readTextBlocks(posted, "r", posted("resetRequesterLayout") === "on" ? [] : textIds("r"));
  const help = readHelpCard(posted);
  const blockErrors = { ...formTexts.errors, ...viewTexts.errors };
  const textErrors = { ...blockErrors, ...help.errors };
  if (Object.keys(textErrors).length) {
    const what = [Object.keys(help.errors).length ? "the help card" : null, Object.keys(blockErrors).length ? "the text blocks" : null].filter(Boolean).join(" and ");
    return { error: `Check ${what}.`, fieldErrors: textErrors };
  }
  const helpCard = help.card === undefined ? {} : { helpTitle: help.card?.title ?? null, helpBody: help.card?.body ?? null };
  const asked = formLayoutToSave(posted, customKeys, formTexts.texts);
  const layout = asked === undefined || posted("resetLayout") === "on" ? asked : withUnlistedPlacements(asked, DEFAULT_FORM_LAYOUT, parseFormLayout(stored?.formLayout), customKeys);
  const formLayout = layout === undefined ? {} : { formLayout: layout ? (layout as unknown as Prisma.InputJsonValue) : Prisma.DbNull };
  // The requester view (the portal's form), the same way.
  const askedView = requesterLayoutToSave(posted, customKeys, viewTexts.texts);
  const storedView = parseRequesterLayout(stored?.requesterLayout);
  const placedView = askedView === undefined || posted("resetRequesterLayout") === "on" ? askedView : withUnlistedPlacements(askedView, DEFAULT_REQUESTER_LAYOUT, storedView, customKeys);
  // Phase 490: a field put back that way is mandatory for requesters again if it was.
  const keptRequired = (storedView?.required ?? []).filter((k) => k.startsWith("cf.") && !customKeys.includes(k.slice(3)));
  const requesterView = placedView && placedView !== askedView && keptRequired.length ? parseRequesterLayout({ ...placedView, required: [...(placedView.required ?? []), ...keptRequired] }) : placedView;
  const requesterLayout = requesterView === undefined ? {} : { requesterLayout: requesterView ? (requesterView as unknown as Prisma.InputJsonValue) : Prisma.DbNull };

  // Life cycle: only an existing one; anything else posted is dropped.
  const askedCycle = String(raw.lifeCycleId ?? "");
  const lifeCycleId = askedCycle ? ((await db.lifeCycle.findUnique({ where: { id: askedCycle }, select: { id: true } }))?.id ?? null) : null;

  try {
    const t = await db.$transaction(async (tx) => {
      if (parsed.data.isDefault) await tx.requestTemplate.updateMany({ where: { kind: parsed.data.kind }, data: { isDefault: false } });
      const data = { ...parsed.data, defaults, fieldConfig, ...catalog, lifeCycleId, ...formLayout, ...requesterLayout, ...helpCard };
      const before = id ? parseQuestions((await tx.requestTemplate.findUnique({ where: { id }, select: { questions: true } }))?.questions) : [];
      const saved = id ? await tx.requestTemplate.update({ where: { id }, data }) : await tx.requestTemplate.create({ data });
      // Phase 253: the PII log, for questions marked or no longer marked as holding PII (or removed while marked).
      for (const line of questionPiiChanges(before, catalog.questions)) {
        await logPii({ message: `${line} in "${saved.name}".`, module: "Requests", subModule: "Service templates", action: "Update", actorId: admin.id }, tx);
      }
      return saved;
    });
    await audit({ actorId: admin.id, action: id ? "update" : "create", entityType: "RequestTemplate", entityId: t.id, changes: { ...parsed.data, defaults, fieldConfig, ...helpCard } });
  } catch (err) {
    return dbErrorToState(err);
  }
  revalidatePath("/admin/templates");
  redirect("/admin/templates");
}

export async function deleteTemplate(id: string): Promise<FormState> {
  const admin = await requireAdmin("admin.templates");
  const t = await db.requestTemplate.findUnique({ where: { id } });
  if (t?.isDefault) return { error: "Choose another default template first." };
  await db.requestTemplate.delete({ where: { id } });
  await audit({ actorId: admin.id, action: "delete", entityType: "RequestTemplate", entityId: id });
  revalidatePath("/admin/templates");
  redirect("/admin/templates");
}

/** A new request additional field from the template page's designers; the page reloads with it as a row. */
export async function addDesignerFieldAction(templateId: string | null, _: FormState, formData: FormData): Promise<FormState> {
  const admin = await requireAdmin("admin.templates");
  try {
    await createDesignerField(
      "request",
      { label: String(formData.get("label") ?? ""), type: String(formData.get("type") ?? "TEXT") as never, options: String(formData.get("options") ?? ""), showInPortal: formData.get("showInPortal") === "on" },
      admin.id,
    );
  } catch (err) {
    if (err instanceof DesignerFieldError) return { error: err.message, fieldErrors: err.fieldErrors };
    throw err;
  }
  revalidatePath("/admin/custom-fields");
  revalidatePath("/", "layout");
  redirect(`/admin/templates/${templateId ?? "new"}`);
}

