// Field-level change history for requests, stored in AuditLog (entityType "Request").
// Display names are captured at change time so history stays readable after renames.
import type { Prisma } from "@/generated/prisma/client";
import { db } from "@/lib/db";

type Tx = Prisma.TransactionClient | typeof db;

export type FieldChange = { field: string; label: string; from: string | null; to: string | null };

/** Tracked request fields: label and, for references, which table holds the display name. */
export const TRACKED_FIELDS: Record<string, { label: string; ref?: string }> = {
  subject: { label: "Subject" },
  description: { label: "Description" },
  kind: { label: "Request kind" },
  requesterId: { label: "Requester", ref: "user" },
  technicianId: { label: "Technician", ref: "user" },
  groupId: { label: "Group", ref: "technicianGroup" },
  siteId: { label: "Site", ref: "site" },
  customerId: { label: "Customer", ref: "customer" },
  serviceContractId: { label: "Service contract", ref: "serviceContract" },
  departmentId: { label: "Department", ref: "department" },
  statusId: { label: "Status", ref: "status" },
  priorityId: { label: "Priority", ref: "priority" },
  impactId: { label: "Impact", ref: "impact" },
  impactDetails: { label: "Impact details" },
  urgencyId: { label: "Urgency", ref: "urgency" },
  levelId: { label: "Level", ref: "level" },
  modeId: { label: "Mode", ref: "mode" },
  requestTypeId: { label: "Request type", ref: "requestType" },
  categoryId: { label: "Category", ref: "category" },
  subCategoryId: { label: "Sub category", ref: "subCategory" },
  itemId: { label: "Item", ref: "item" },
  slaId: { label: "SLA", ref: "sla" },
  resolution: { label: "Resolution" },
  closureCodeId: { label: "Closure code", ref: "closureCode" },
  closureComments: { label: "Closure comments" },
  emailsToNotify: { label: "Emails to notify" },
  resolutionDueAt: { label: "Due by" },
  responseDueAt: { label: "Response due by" },
  createdAt: { label: "Created date" },
};

const SHORT_TEXT = 300;

async function nameOf(tx: Tx, ref: string, id: string): Promise<string> {
  // Each lookup table has a `name` column.
  const delegate = (tx as unknown as Record<string, { findUnique: (a: object) => Promise<{ name: string } | null> }>)[ref];
  const row = await delegate.findUnique({ where: { id }, select: { name: true } });
  return row?.name ?? "(deleted)";
}

function display(value: unknown): string | null {
  if (value === null || value === undefined || value === "") return null;
  if (value instanceof Date) return value.toISOString();
  if (Array.isArray(value)) return value.length ? value.join(", ") : null;
  const s = String(value);
  return s.length > SHORT_TEXT ? `${s.slice(0, SHORT_TEXT)}…` : s;
}

/** Compares tracked request fields and returns human-readable changes. */
export function diffRequest(tx: Tx, before: Record<string, unknown>, after: Record<string, unknown>): Promise<FieldChange[]> {
  return diffFields(tx, TRACKED_FIELDS, before, after);
}

/** Compares the given fields (present in `after`) and returns human-readable changes. */
export async function diffFields(
  tx: Tx,
  fields: Record<string, { label: string; ref?: string }>,
  before: Record<string, unknown>,
  after: Record<string, unknown>,
): Promise<FieldChange[]> {
  const changes: FieldChange[] = [];
  // A stored decimal (a Prisma Decimal) compares by value with the number a form posts.
  const plain = (v: unknown) => (v != null && typeof v === "object" && !(v instanceof Date) && "toNumber" in v ? Number(v) : v);
  for (const [field, meta] of Object.entries(fields)) {
    if (!(field in after)) continue;
    const a = plain(before[field]);
    const b = plain(after[field]);
    const same =
      a instanceof Date || b instanceof Date
        ? (a as Date | null)?.getTime?.() === (b as Date | null)?.getTime?.()
        : JSON.stringify(a ?? null) === JSON.stringify(b ?? null);
    if (same) continue;
    const from = meta.ref && a ? await nameOf(tx, meta.ref, String(a)) : display(a);
    const to = meta.ref && b ? await nameOf(tx, meta.ref, String(b)) : display(b);
    changes.push({ field, label: meta.label, from, to });
  }
  return changes;
}

export async function recordHistory(
  tx: Tx,
  requestId: string,
  actor: { id: string | null; type: "user" | "system" },
  action: string,
  changes?: FieldChange[] | Record<string, unknown>,
) {
  await tx.auditLog.create({
    data: {
      actorId: actor.id,
      actorType: actor.type,
      action,
      entityType: "Request",
      entityId: requestId,
      changes: (changes ?? undefined) as Prisma.InputJsonValue | undefined,
    },
  });
}
