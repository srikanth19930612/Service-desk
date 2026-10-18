// Custom actions: named, reusable automation steps on requests. Pure definitions; the
// executor is in ./run.ts.
import * as z from "zod";
import { CriteriaSchema } from "@/lib/requests/criteria";
import { SETTABLE_FIELDS, type SettableField } from "@/lib/requests/rules";

export const ACTION_KINDS = {
  NOTIFICATION: "Notification",
  FIELD_UPDATE: "Field update",
  TASK: "Task",
  CHECKLIST: "Checklist",
  APPROVAL: "Approval",
  WEBHOOK: "Webhook",
  TIMER: "Timer",
} as const;
export type ActionKind = keyof typeof ACTION_KINDS;
export const ACTION_KIND_LIST = Object.keys(ACTION_KINDS) as ActionKind[];

const id = z.string().trim().min(1);
const settable = z.enum(Object.keys(SETTABLE_FIELDS) as [SettableField, ...SettableField[]]);

/** Recipients: user ids, email addresses, "requester", "technician", "group" or "role:Name". */
const Targets = z.array(z.string().trim().min(1).max(200)).min(1, { error: "Add at least one recipient." }).max(50);

export const NotificationConfig = z.object({
  to: Targets,
  subject: z.string().trim().min(1, { error: "Enter a subject." }).max(300),
  body: z.string().trim().min(1, { error: "Enter a message." }).max(5000),
});

export const FieldUpdateConfig = z.object({
  set: z.array(z.object({ field: settable, value: id })).min(1, { error: "Set at least one field." }).max(20),
  /** When false, only empty fields are filled in. */
  override: z.boolean().default(true),
});

export const TaskConfig = z.object({
  templateId: id,
  /** Optional overrides of the template. */
  title: z.string().trim().max(250).nullish(),
  groupId: z.string().nullish(),
  ownerId: z.string().nullish(),
  dueInHours: z.number().int().min(0).max(24 * 365).nullish(),
});

export const ChecklistConfig = z.object({ templateId: id });

export const ApprovalConfig = z.object({
  approverIds: z.array(id).min(1, { error: "Pick at least one approver." }).max(20),
  /** "anyone": one approval completes the stage; "everyone": all must approve. */
  rule: z.enum(["anyone", "everyone"]).default("everyone"),
});

export const WEBHOOK_METHODS = ["GET", "POST", "PUT", "DELETE"] as const;
const Pairs = z.array(z.object({ name: z.string().trim().min(1).max(200), value: z.string().max(2000) })).max(30);
export const WebhookConfig = z.object({
  url: z.string().trim().url({ error: "Enter a full http(s) URL." }).max(2000),
  method: z.enum(WEBHOOK_METHODS).default("POST"),
  headers: Pairs.default([]),
  /** Sent as the query string for GET and DELETE, as a JSON object otherwise. Values take placeholders. */
  params: Pairs.default([]),
});

export const TimerConfig = z.object({
  days: z.number().int().min(0).max(365).default(0),
  hours: z.number().int().min(0).max(23).default(0),
  minutes: z.number().int().min(0).max(59).default(0),
  /** Count only the site's operational hours. */
  operationalHours: z.boolean().default(false),
  /** Stand still while the request is in a status that stops the SLA timer. */
  pauseAtStop: z.boolean().default(false),
  /** Abort while running when the request matches (null: never abort early). */
  abortWhen: CriteriaSchema.nullable().default(null),
  onAbort: z.array(id).max(20).default([]),
  onEnd: z.array(id).max(20).default([]),
  /** Clear a running timer when the request is closed. */
  clearOnClose: z.boolean().default(true),
});

export const CONFIG_SCHEMAS = {
  NOTIFICATION: NotificationConfig,
  FIELD_UPDATE: FieldUpdateConfig,
  TASK: TaskConfig,
  CHECKLIST: ChecklistConfig,
  APPROVAL: ApprovalConfig,
  WEBHOOK: WebhookConfig,
  TIMER: TimerConfig,
} as const;

export type ActionConfig = {
  [K in ActionKind]: { kind: K; config: z.infer<(typeof CONFIG_SCHEMAS)[K]> };
}[ActionKind];

/** Parses a stored action; null when the row is malformed (it is then skipped, never a crash). */
export function parseAction(row: { kind: string; config: unknown }): ActionConfig | null {
  const kind = row.kind as ActionKind;
  const schema = CONFIG_SCHEMAS[kind];
  if (!schema) return null;
  const parsed = schema.safeParse(row.config);
  return parsed.success ? ({ kind, config: parsed.data } as ActionConfig) : null;
}

export const timerMinutes = (c: z.infer<typeof TimerConfig>) => c.days * 1440 + c.hours * 60 + c.minutes;

/** Hosts a webhook may never call: this server's own loopback and link-local addresses. */
export function webhookUrlError(url: string): string | null {
  let u: URL;
  try {
    u = new URL(url);
  } catch {
    return "Enter a full http(s) URL.";
  }
  if (u.protocol !== "http:" && u.protocol !== "https:") return "Only http and https URLs can be called.";
  const host = u.hostname.toLowerCase();
  if (host === "localhost" || host.endsWith(".localhost") || host === "0.0.0.0" || host === "::1" || host === "[::1]" || /^127\./.test(host) || /^169\.254\./.test(host)) {
    return "Webhooks cannot call this server's own address.";
  }
  return null;
}

/** Fills {{placeholders}} in webhook values; unknown names become empty. */
export function fillPlaceholders(text: string, values: Record<string, string | null | undefined>) {
  return text.replace(/\{\{\s*([a-zA-Z0-9_.]+)\s*\}\}/g, (_, key: string) => values[key] ?? "");
}

export const TriggerSchema = z
  .object({
    name: z.string().trim().min(1, { error: "Required." }).max(200),
    description: z.string().trim().max(2000).nullable(),
    kind: z.enum(["INCIDENT", "SERVICE_REQUEST"]).nullable(),
    siteId: z.string().nullable(),
    onCreate: z.boolean(),
    onUpdate: z.boolean(),
    onDelete: z.boolean(),
    executeDuring: z.enum(["ANY", "WITHIN_HOURS", "OUTSIDE_HOURS"]),
    isActive: z.boolean(),
    sortOrder: z.number().int().min(0),
    criteria: CriteriaSchema,
    actionIds: z.array(id).min(1, { error: "Pick at least one action." }).max(20),
  })
  .refine((t) => t.onCreate || t.onUpdate || t.onDelete, { path: ["onCreate"], error: "Run the trigger on create, on edit, on delete, or several." });
export type TriggerInput = z.infer<typeof TriggerSchema>;
