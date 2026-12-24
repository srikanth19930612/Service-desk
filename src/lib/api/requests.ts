// Phase 426: requests as the API gives and takes them. Everything goes through the same doors as
// the console: the visibility of the person the key acts as (lib/requests/scope.ts) and the
// request service (business rules, SLA, notifications and history all run as they do for a form).
import * as z from "zod";
import { audit } from "@/lib/audit";
import { db } from "@/lib/db";
import { scopeFor } from "@/lib/permissions";
import { oneRequestWhere, requestWhereFor } from "@/lib/requests/scope";
import { addComment, createRequest, refFor, RequestError } from "@/lib/requests/service";
import { getSetting } from "@/lib/settings";
import type { Prisma } from "@/generated/prisma/client";
import type { ApiCaller } from "./caller";

const person = { select: { name: true, email: true } };
const named = { select: { name: true } };
const SELECT = {
  id: true,
  number: true,
  kind: true,
  subject: true,
  description: true,
  createdAt: true,
  updatedAt: true,
  responseDueAt: true,
  resolutionDueAt: true,
  resolvedAt: true,
  closedAt: true,
  isOverdue: true,
  status: { select: { name: true, statusType: true } },
  priority: named,
  category: named,
  group: named,
  site: named,
  customer: named,
  requester: person,
  technician: person,
} satisfies Prisma.RequestSelect;
type Row = Prisma.RequestGetPayload<{ select: typeof SELECT }>;

const iso = (date: Date | null) => (date ? date.toISOString() : null);
const base = () => (process.env.APP_URL ?? "").trim().replace(/\/+$/, "");

/** One request as the API shows it. The description is given only for a single request. */
export function shapeRequest(row: Row, settings: Parameters<typeof refFor>[1], withDescription = false) {
  return {
    number: row.number,
    ref: refFor(row, settings),
    kind: row.kind === "INCIDENT" ? "incident" : "service_request",
    subject: row.subject,
    ...(withDescription ? { description: row.description ?? "" } : {}),
    status: row.status.name,
    open: row.status.statusType !== "COMPLETED",
    priority: row.priority?.name ?? null,
    category: row.category?.name ?? null,
    group: row.group?.name ?? null,
    site: row.site?.name ?? null,
    customer: row.customer?.name ?? null,
    requester: { name: row.requester.name, email: row.requester.email },
    technician: row.technician ? { name: row.technician.name, email: row.technician.email } : null,
    created_at: row.createdAt.toISOString(),
    updated_at: row.updatedAt.toISOString(),
    response_due_at: iso(row.responseDueAt),
    due_at: iso(row.resolutionDueAt),
    overdue: row.isOverdue,
    resolved_at: iso(row.resolvedAt),
    closed_at: iso(row.closedAt),
    url: `${base()}/requests/${row.number}`,
  };
}

export type ApiFailure = { status: number; code: string; message: string; fields?: Record<string, string[]> };
const fail = (status: number, code: string, message: string, fields?: Record<string, string[]>): ApiFailure => ({ status, code, message, fields });
export const isFailure = (value: unknown): value is ApiFailure => typeof value === "object" && value !== null && "code" in value && "status" in value;

const fieldsOf = (error: z.ZodError) => z.flattenError(error).fieldErrors as Record<string, string[]>;

const ListQuery = z.object({
  status: z.enum(["open", "closed", "all"]).default("all"),
  updated_since: z.iso.datetime({ offset: true, error: "Give a time such as 2027-01-15T09:00:00Z." }).optional(),
  after: z.coerce.number().int().min(0).max(2_000_000_000).default(0),
  limit: z.coerce.number().int().min(1).max(100).default(50),
});

/** The requests the key's person may see, by number, a page at a time. `next` is the `after` of the next page. */
export async function listRequests(caller: ApiCaller, params: URLSearchParams) {
  const parsed = ListQuery.safeParse(Object.fromEntries([...params].filter(([, value]) => value !== "")));
  if (!parsed.success) return fail(422, "invalid", "Check the query.", fieldsOf(parsed.error));
  const query = parsed.data;
  const visible = requestWhereFor(caller.user, "view");
  if (!visible) return fail(403, "forbidden", "The person this key acts as may not see requests.");
  const where: Prisma.RequestWhereInput = {
    AND: [
      visible,
      { number: { gt: query.after } },
      ...(query.status === "all" ? [] : [{ status: { statusType: query.status === "open" ? ("IN_PROGRESS" as const) : ("COMPLETED" as const) } }]),
      ...(query.updated_since ? [{ updatedAt: { gte: new Date(query.updated_since) } }] : []),
    ],
  };
  const rows = await db.request.findMany({ where, select: SELECT, orderBy: { number: "asc" }, take: query.limit + 1 });
  const page = rows.slice(0, query.limit);
  const settings = await getSetting("requests");
  return { data: page.map((row) => shapeRequest(row, settings)), next: rows.length > query.limit ? page[page.length - 1].number : null };
}

const numberOf = (raw: string) => (/^\d{1,10}$/.test(raw) ? Number(raw) : null);

async function findVisible(caller: ApiCaller, rawNumber: string, action: "view" | "edit") {
  const number = numberOf(rawNumber);
  const visible = requestWhereFor(caller.user, action);
  if (number === null || !visible) return null;
  return db.request.findFirst({ where: { AND: [visible, { number }] }, select: SELECT });
}

/** One request by its number, with its description. A request the person may not see is "not found". */
export async function oneRequest(caller: ApiCaller, rawNumber: string) {
  const row = await findVisible(caller, rawNumber, "view");
  if (!row) return fail(404, "not_found", "There is no such request.");
  return { data: shapeRequest(row, await getSetting("requests"), true) };
}

const name = z.string().trim().min(1).max(200);
const CreateBody = z.strictObject({
  subject: z.string().trim().min(1, { error: "Give a subject." }).max(250),
  description: z.string().max(50_000).optional(),
  kind: z.enum(["incident", "service_request"]).default("incident"),
  /** Someone the desk already knows; without it the request is raised for the person the key acts as. */
  requester_email: z.email().max(254).optional(),
  priority: name.optional(),
  category: name.optional(),
  site: name.optional(),
  group: name.optional(),
});

const same = (value: string) => ({ equals: value, mode: "insensitive" as const });

/**
 * Raises a request. The requester must be someone the desk already knows: a key does not make
 * people. Priority, category, site and group are given by name and must exist.
 */
export async function createFromApi(caller: ApiCaller, body: Record<string, unknown>) {
  const parsed = CreateBody.safeParse(body);
  if (!parsed.success) return fail(422, "invalid", "Check the fields.", fieldsOf(parsed.error));
  const input = parsed.data;
  if (!scopeFor(caller.user.grants, "requests", "create")) return fail(403, "forbidden", "The person this key acts as may not create requests.");

  const fields: Record<string, string[]> = {};
  const requester = input.requester_email
    ? await db.user.findFirst({ where: { email: same(input.requester_email), isActive: true }, select: { id: true } })
    : { id: caller.user.id };
  if (!requester) fields.requester_email = ["No active person has this email address."];
  const priority = input.priority ? await db.priority.findFirst({ where: { name: same(input.priority) }, select: { id: true } }) : null;
  if (input.priority && !priority) fields.priority = ["There is no priority of this name."];
  const category = input.category ? await db.category.findFirst({ where: { name: same(input.category) }, select: { id: true } }) : null;
  if (input.category && !category) fields.category = ["There is no category of this name."];
  const site = input.site ? await db.site.findFirst({ where: { name: same(input.site) }, select: { id: true } }) : null;
  if (input.site && !site) fields.site = ["There is no site of this name."];
  const groups = input.group ? await db.technicianGroup.findMany({ where: { name: same(input.group) }, select: { id: true }, take: 2 }) : [];
  if (input.group && groups.length !== 1) fields.group = [groups.length ? "More than one group has this name." : "There is no group of this name."];
  if (Object.keys(fields).length || !requester) return fail(422, "invalid", "Check the fields.", fields);

  let created: { id: string };
  try {
    created = await createRequest(
      {
        kind: input.kind === "incident" ? "INCIDENT" : "SERVICE_REQUEST",
        subject: input.subject,
        description: input.description ?? null,
        requesterId: requester.id,
        priorityId: priority?.id,
        categoryId: category?.id,
        siteId: site?.id,
        groupId: groups[0]?.id,
      },
      caller.actor,
      { source: "console" },
    );
  } catch (err) {
    if (err instanceof RequestError) return fail(422, "invalid", err.message, cleanFields(err.fieldErrors));
    throw err;
  }
  await audit({ actorId: caller.user.id, action: "api.create", entityType: "Request", entityId: created.id, changes: { apiKey: caller.prefix }, ipAddress: caller.ip });
  const row = await db.request.findUniqueOrThrow({ where: { id: created.id }, select: SELECT });
  return { data: shapeRequest(row, await getSetting("requests"), true) };
}

function cleanFields(errors: Record<string, string[]> | undefined) {
  const out = Object.fromEntries(Object.entries(errors ?? {}).filter(([, list]) => list?.length));
  return Object.keys(out).length ? out : undefined;
}

const NoteBody = z.strictObject({
  text: z.string().trim().min(1, { error: "Give the note's text." }).max(20_000),
  /** Shown to the requester in the portal; private by default. */
  public: z.boolean().default(false),
});

/** Adds a note to a request the key's person may edit. */
export async function noteFromApi(caller: ApiCaller, rawNumber: string, body: Record<string, unknown>) {
  const parsed = NoteBody.safeParse(body);
  if (!parsed.success) return fail(422, "invalid", "Check the fields.", fieldsOf(parsed.error));
  const number = numberOf(rawNumber);
  const seen = number === null ? null : await findVisible(caller, rawNumber, "view");
  if (!seen) return fail(404, "not_found", "There is no such request.");
  const editable = oneRequestWhere(caller.user, "edit", seen.id);
  if (!editable || !(await db.request.findFirst({ where: editable, select: { id: true } }))) return fail(403, "forbidden", "The person this key acts as may not change this request.");
  try {
    await addComment(seen.id, { kind: "NOTE", body: parsed.data.text, isPublic: parsed.data.public }, caller.actor);
  } catch (err) {
    if (err instanceof RequestError) return fail(422, "invalid", err.message);
    throw err;
  }
  await audit({ actorId: caller.user.id, action: "api.note", entityType: "Request", entityId: seen.id, changes: { apiKey: caller.prefix }, ipAddress: caller.ip });
  return { data: { ref: refFor(seen, await getSetting("requests")), number: seen.number } };
}
