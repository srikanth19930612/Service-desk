// Problem templates: default field values for the New problem form, plus tasks added when the
// problem is created from the template.
import type { Prisma } from "@/generated/prisma/client";

/** The fields a template may prefill. Anything else stored in `defaults` is ignored. */
export const TEMPLATE_FIELDS = ["title", "description", "priorityId", "impactId", "urgencyId", "categoryId", "groupId", "servicesAffected"] as const;
export type TemplateField = (typeof TEMPLATE_FIELDS)[number];

export function templateDefaults(json: unknown): Partial<Record<TemplateField, string>> {
  if (!json || typeof json !== "object" || Array.isArray(json)) return {};
  const out: Partial<Record<TemplateField, string>> = {};
  for (const key of TEMPLATE_FIELDS) {
    const v = (json as Record<string, unknown>)[key];
    if (typeof v === "string" && v.trim()) out[key] = v;
  }
  return out;
}

export type TemplateTask = { title: string };

export function templateTasks(json: unknown): TemplateTask[] {
  if (!Array.isArray(json)) return [];
  return json.flatMap((t) => (t && typeof t.title === "string" && t.title.trim() ? [{ title: t.title.trim().slice(0, 250) }] : []));
}

/** The work tasks a template adds to a new problem. */
export function taskRowsFor(problemId: string, json: unknown, createdById: string | null): Prisma.WorkTaskCreateManyInput[] {
  return templateTasks(json).map((t, i) => ({ problemId, title: t.title, sortOrder: i, createdById }));
}
