// The audit log's filters (Setup > Audit log), as in the reference: free text over operations,
// record types, record ids and people; the record type; a time range (presets or custom days,
// in the app's time zone); newest or oldest first. The page and its CSV export share them.
import { DateTime } from "luxon";
import type { Prisma } from "@/generated/prisma/client";
import { codesFor } from "@/lib/audit-labels";
import { RANGES, rangeSpan, type RangeKey } from "@/lib/requests/queries";

export const AUDIT_PAGE_SIZE = 100;
/** The CSV export stops here; narrow the filters for more. */
export const AUDIT_EXPORT_LIMIT = 50_000;

export type AuditParams = { q: string; entity: string; range: RangeKey | ""; from: string; to: string; order: "newest" | "oldest" };

export function parseAuditParams(sp: Record<string, string | string[] | undefined>): AuditParams {
  const s = (k: string) => (typeof sp[k] === "string" ? (sp[k] as string).trim() : "");
  const day = (v: string) => (/^\d{4}-\d{2}-\d{2}$/.test(v) && DateTime.fromISO(v).isValid ? v : "");
  return {
    q: s("q").slice(0, 100),
    entity: s("entity").slice(0, 100),
    range: (s("range") in RANGES ? s("range") : "") as RangeKey | "",
    from: day(s("from")),
    to: day(s("to")),
    order: s("order") === "oldest" ? "oldest" : "newest",
  };
}

export function auditWhere(p: AuditParams, now = new Date()): Prisma.AuditLogWhereInput {
  const and: Prisma.AuditLogWhereInput[] = [];
  // Phase 512: "Password" is everything about Passwords: each one, and access, uploads and codes too.
  if (p.entity) and.push(p.entity === "Credential" ? { OR: [{ entityType: "Credential" }, { action: { startsWith: "vault." } }] } : { entityType: p.entity });
  const span = rangeSpan(p, now);
  if (span) and.push({ createdAt: span });
  if (p.q) {
    const has = { contains: p.q, mode: "insensitive" as const };
    // Phase 394: the page shows words for the codes, so the words find them too.
    const { operations, records, parts } = codesFor(p.q);
    const coded: Prisma.AuditLogWhereInput[] = parts.flatMap((c) => [{ action: { contains: c, mode: "insensitive" as const } }, { entityType: { contains: c, mode: "insensitive" as const } }]);
    if (operations.length) coded.push({ action: { in: operations } });
    if (records.length) coded.push({ entityType: { in: records } });
    and.push({
      OR: [
        { action: has }, { entityType: has }, { entityId: p.q }, { actor: { OR: [{ name: has }, { email: has }] } }, ...coded,
        // Phase 512: a kept password is found by its name, its site and its customer; an access by whose it is.
        { action: { startsWith: "vault.access_" }, changes: { path: ["person"], string_contains: p.q, mode: "insensitive" } },
        ...["name", "site", "customer"].map((k): Prisma.AuditLogWhereInput => ({ entityType: "Credential", changes: { path: [k], string_contains: p.q, mode: "insensitive" } })),
        ...(/^system$/i.test(p.q) ? [{ actorType: "system" }] : []),
      ],
    });
  }
  return and.length ? { AND: and } : {};
}

export const auditOrder = (p: AuditParams): Prisma.AuditLogOrderByWithRelationInput[] => [{ createdAt: p.order === "oldest" ? "asc" : "desc" }, { id: "asc" }];

/** The filters as a query string (without page), for links and the export. */
export function auditQuery(p: AuditParams, patch: Partial<AuditParams> & { page?: number } = {}) {
  const m = { ...p, ...patch };
  const out = new URLSearchParams();
  if (m.q) out.set("q", m.q);
  if (m.entity) out.set("entity", m.entity);
  if (m.range) out.set("range", m.range);
  if (m.range === "custom" && m.from) out.set("from", m.from);
  if (m.range === "custom" && m.to) out.set("to", m.to);
  if (m.order !== "newest") out.set("order", m.order);
  if (patch.page && patch.page > 1) out.set("page", String(patch.page));
  const s = out.toString();
  return s ? `?${s}` : "";
}
