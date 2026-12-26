"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import * as z from "zod";
import { audit } from "@/lib/audit";
import { requireAdmin } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { dbErrorToState, formToObject, type FormState } from "@/lib/form";
import { CriteriaSchema } from "@/lib/requests/criteria";
import { unknownCustomFieldError } from "@/lib/requests/criteria-fields";

const num = (v: unknown) => (v === undefined || v === "" ? 0 : Number(v));
const minutesFrom = (raw: Record<string, unknown>, prefix: string) =>
  num(raw[`${prefix}Days`]) * 1440 + num(raw[`${prefix}Hours`]) * 60 + num(raw[`${prefix}Minutes`]);

const SlaSchema = z.object({
  name: z.string().trim().min(1, { error: "Required." }).max(200),
  description: z.string().trim().max(2000).nullable(),
  kind: z.enum(["INCIDENT", "SERVICE_REQUEST"]),
  siteId: z.string().nullable(),
  criteria: CriteriaSchema,
  responseMinutes: z.number().int().min(0).max(525_600).nullable(),
  resolutionMinutes: z.number().int().min(1, { error: "Set a resolution target." }).max(525_600),
  ignoreOperationalHours: z.boolean(),
  includeHolidays: z.boolean(),
  includeWeekends: z.boolean(),
  isActive: z.boolean(),
  sortOrder: z.number().int().min(0),
});

const EscalationSchema = z.object({
  kind: z.enum(["RESPONSE", "RESOLUTION"]),
  level: z.number().int().min(1).max(4),
  offsetMinutes: z.number().int().min(-525_600).max(525_600),
  notifyTechnician: z.boolean(),
  notifyGroup: z.boolean(),
  notifyUserIds: z.array(z.string()),
  reassignToId: z.string().nullable(),
  toManager: z.boolean(),
});

/** Phase 447: "Reassign to" the manager above whoever has the request, rather than one named person. */
const TO_MANAGER = "manager";

const ESCALATION_SLOTS = [
  ["RESPONSE", 1],
  ["RESOLUTION", 1],
  ["RESOLUTION", 2],
  ["RESOLUTION", 3],
  ["RESOLUTION", 4],
] as const;

export async function saveSla(id: string | null, _: FormState, formData: FormData): Promise<FormState> {
  const admin = await requireAdmin("admin.automation");
  const raw = formToObject(formData);
  let criteria: unknown;
  try {
    criteria = JSON.parse(String(raw.criteria ?? "{}"));
  } catch {
    return { fieldErrors: { criteria: ["Conditions could not be read."] } };
  }
  const response = minutesFrom(raw, "response");
  const parsed = SlaSchema.safeParse({
    name: raw.name,
    description: String(raw.description ?? "") || null,
    kind: raw.kind,
    siteId: String(raw.siteId ?? "") || null,
    criteria,
    responseMinutes: response > 0 ? response : null,
    resolutionMinutes: minutesFrom(raw, "resolution"),
    ignoreOperationalHours: raw.ignoreOperationalHours === "on",
    includeHolidays: raw.includeHolidays === "on",
    includeWeekends: raw.includeWeekends === "on",
    isActive: raw.isActive === "on",
    sortOrder: num(raw.sortOrder),
  });
  if (!parsed.success) {
    const fe = z.flattenError(parsed.error).fieldErrors as Record<string, string[]>;
    if (fe.criteria) fe.criteria = ["Every condition needs a value."];
    return { fieldErrors: fe };
  }
  const unknownSla = await unknownCustomFieldError(parsed.data.criteria);
  if (unknownSla) return { fieldErrors: { criteria: [unknownSla] } };

  const escalations: z.infer<typeof EscalationSchema>[] = [];
  for (const [kind, level] of ESCALATION_SLOTS) {
    const key = `esc_${kind}_${level}`;
    if (raw[`${key}_enabled`] !== "on") continue;
    const ids = raw[`${key}_users`];
    const minutes = num(raw[`${key}_minutes`]);
    const e = EscalationSchema.safeParse({
      kind,
      level,
      offsetMinutes: raw[`${key}_when`] === "before" ? -minutes : minutes,
      notifyTechnician: raw[`${key}_tech`] === "on",
      notifyGroup: raw[`${key}_group`] === "on",
      notifyUserIds: (Array.isArray(ids) ? ids : ids ? [ids] : []).map(String).filter(Boolean),
      reassignToId: [TO_MANAGER, ""].includes(String(raw[`${key}_reassign`] ?? "")) ? null : String(raw[`${key}_reassign`]),
      toManager: raw[`${key}_reassign`] === TO_MANAGER,
    });
    if (!e.success) return { fieldErrors: { [key]: ["Check this escalation."] } };
    if (!e.data.notifyTechnician && !e.data.notifyGroup && e.data.notifyUserIds.length === 0 && !e.data.reassignToId && !e.data.toManager) {
      return { fieldErrors: { [key]: ["Choose who to notify or whom to reassign to."] } };
    }
    escalations.push(e.data);
  }

  try {
    const sla = await db.$transaction(async (tx) => {
      const row = id ? await tx.sla.update({ where: { id }, data: parsed.data }) : await tx.sla.create({ data: parsed.data });
      await tx.slaEscalation.deleteMany({ where: { slaId: row.id } });
      await tx.slaEscalation.createMany({ data: escalations.map((e) => ({ ...e, slaId: row.id })) });
      return row;
    });
    await audit({ actorId: admin.id, action: id ? "update" : "create", entityType: "Sla", entityId: sla.id, changes: { ...parsed.data, escalations } });
  } catch (err) {
    return dbErrorToState(err);
  }
  revalidatePath("/admin/slas");
  redirect(`/admin/slas?kind=${parsed.data.kind}`);
}

export async function deleteSla(id: string): Promise<FormState> {
  const admin = await requireAdmin("admin.automation");
  // Phase 429: an SLA a service contract keeps goes when its target is cleared on the contract.
  if (await db.sla.findFirst({ where: { id, ownerContractId: { not: null } }, select: { id: true } })) return { error: "A service contract keeps this SLA. Clear the priority target on the contract instead." };
  // Requests keep their due dates; their slaId becomes empty.
  await db.sla.delete({ where: { id } });
  await audit({ actorId: admin.id, action: "delete", entityType: "Sla", entityId: id });
  revalidatePath("/admin/slas");
  redirect("/admin/slas");
}
