// Phase 340: a requester's own custom views of their requests in the portal (the reference lets
// requesters create custom views). The conditions use the console's criteria engine, on a short
// list of what a requester already sees on a request: subject, description, type, status as the
// portal words it, template, technician, requester and dates. Views are private to the person, and
// a view only narrows what they may read (portalVisibleWhere); it never shows a request they could
// not open. Server only.
import type { Prisma } from "@/generated/prisma/client";
import { CustomViewError, type CustomView } from "@/lib/custom-views";
import type { BuilderField } from "@/lib/custom-view-catalogues";
import { db } from "@/lib/db";
import { firstWeekday } from "@/lib/instance";
import { loadPortalProfile, portalStatus, portalVisibleWhere, visibleTemplates } from "@/lib/portal";
import { CRITERIA_PARAM, criteriaParam, parseCriteria, type Criteria, type FieldCatalogue, type Option, type Where } from "@/lib/record-criteria";
import { criteriaWhere } from "@/lib/record-criteria-where";
import { appTimeZone } from "@/lib/time";

/** The SavedView module of the portal's request views (apart from the console's "requests"). */
export const PORTAL_REQUESTS = "portal-requests";

/** Views one requester may keep. */
export const MAX_PORTAL_VIEWS = 30;

const KIND_OPTIONS: Option[] = [
  { value: "INCIDENT", label: "Incident" },
  { value: "SERVICE_REQUEST", label: "Service request" },
];

/**
 * What a requester's view can test, with its choices. Statuses go by the portal's wording ("Waiting"
 * stands for every status that stops the clock), so one choice can cover several statuses; the
 * templates are those the person may use.
 */
export async function portalViewFields(userId: string): Promise<{ catalogue: FieldCatalogue; fields: BuilderField[] }> {
  const [statuses, templates] = await Promise.all([
    db.status.findMany({ orderBy: [{ sortOrder: "asc" }, { name: "asc" }], select: { id: true, name: true, systemKey: true, statusType: true, stopTimer: true } }),
    loadPortalProfile(userId).then(visibleTemplates),
  ]);
  const byLabel = new Map<string, string[]>();
  for (const s of statuses) {
    const label = portalStatus(s);
    byLabel.set(label, [...(byLabel.get(label) ?? []), s.id]);
  }
  const statusOptions: Option[] = [...byLabel.keys()].map((label) => ({ value: label, label }));
  const stateOptions: Option[] = [
    { value: "open", label: "Open" },
    { value: "closed", label: "Closed" },
  ];
  const templateOptions: Option[] = templates.map((t) => ({ value: t.id, label: t.name }));
  const catalogue: FieldCatalogue = {
    subject: { kind: "text", label: "Subject", path: ["subject"], nullable: false },
    description: { kind: "text", label: "Description", path: ["description"] },
    kind: { kind: "choice", label: "Request type", column: "kind", options: KIND_OPTIONS },
    state: { kind: "rule", label: "Open or closed", options: stateOptions, where: (v) => ({ status: { statusType: v === "closed" ? "COMPLETED" : "IN_PROGRESS" } }) },
    status: { kind: "rule", label: "Status", options: statusOptions, where: (v) => ({ statusId: { in: byLabel.get(v) ?? [] } }) },
    templateId: { kind: "ref", label: "Template", column: "templateId", source: "template" },
    technician: { kind: "text", label: "Technician", path: ["technician", "name"] },
    requester: { kind: "text", label: "Requester", path: ["requester", "name"], nullable: false },
    createdAt: { kind: "date", label: "Created", column: "createdAt", nullable: false },
    lastActivityAt: { kind: "date", label: "Last updated", column: "lastActivityAt", nullable: false },
  };
  const options: Record<string, Option[]> = { template: templateOptions };
  const fields = Object.entries(catalogue).map(([key, f]): BuilderField => {
    switch (f.kind) {
      case "ref":
        return { key, label: f.label, kind: f.kind, nullable: f.nullable, options: options[f.source] ?? [] };
      case "choice":
      case "rule":
        return { key, label: f.label, kind: f.kind, options: f.options };
      case "text":
      case "date":
        return { key, label: f.label, kind: f.kind, nullable: f.nullable };
      default:
        return { key, label: f.label, kind: f.kind };
    }
  });
  return { catalogue, fields };
}

const toView = (v: { id: string; name: string; params: string; user: { name: string } }): CustomView => ({
  id: v.id,
  name: v.name,
  isPublic: false,
  mine: true,
  ownerName: v.user.name,
  criteria: new URLSearchParams(v.params).get(CRITERIA_PARAM) ?? "",
});

/** The person's own views, by name. Nobody else's are listed, whatever their flags. */
export async function listPortalViews(userId: string): Promise<CustomView[]> {
  const rows = await db.savedView.findMany({
    where: { userId, module: PORTAL_REQUESTS },
    orderBy: [{ name: "asc" }, { createdAt: "asc" }],
    include: { user: { select: { name: true } } },
  });
  return rows.map(toView);
}

/** Creates a view, or changes one of the person's own (`id`). Always private. */
export async function savePortalView(input: { userId: string; id?: string | null; name: string; criteria: Criteria }) {
  const name = input.name.trim().slice(0, 60);
  if (!name) throw new CustomViewError("Name the view.", "name");
  if (!input.criteria.conditions.length) throw new CustomViewError("Add at least one condition.");
  const params = new URLSearchParams({ [CRITERIA_PARAM]: criteriaParam(input.criteria) }).toString();
  const { userId } = input;
  const clash = await db.savedView.findFirst({
    where: { userId, module: PORTAL_REQUESTS, name: { equals: name, mode: "insensitive" }, ...(input.id ? { NOT: { id: input.id } } : {}) },
    select: { id: true },
  });
  if (clash) throw new CustomViewError("You already have a view of that name.", "name");
  if (input.id) {
    const own = await db.savedView.findFirst({ where: { id: input.id, userId, module: PORTAL_REQUESTS }, select: { id: true } });
    if (!own) throw new CustomViewError("You can change only your own views.");
    return db.savedView.update({ where: { id: input.id }, data: { name, params, isPublic: false } });
  }
  if ((await db.savedView.count({ where: { userId, module: PORTAL_REQUESTS } })) >= MAX_PORTAL_VIEWS) {
    throw new CustomViewError(`You can keep up to ${MAX_PORTAL_VIEWS} views. Delete one first.`);
  }
  return db.savedView.create({ data: { userId, module: PORTAL_REQUESTS, name, params, columns: [], isPublic: false } });
}

/** Deletes one of the person's own views. */
export async function deletePortalView(userId: string, id: string) {
  const { count } = await db.savedView.deleteMany({ where: { id, userId, module: PORTAL_REQUESTS } });
  return count > 0;
}

type Params = Record<string, string | string[] | undefined>;

/**
 * What the requests list needs for a custom view: the person's views, the one open (saved, or
 * applied from the address without saving), and its filter, always inside what the person may
 * read. Conditions on anything outside the requester's list (a hand-made address naming a console
 * column) are left out and counted in `dropped`.
 */
export async function portalViewState(userId: string, sp: Params, now = new Date()) {
  const savedId = typeof sp.saved === "string" ? sp.saved : "";
  const applied = typeof sp[CRITERIA_PARAM] === "string" ? (sp[CRITERIA_PARAM] as string) : "";
  const [views, { catalogue, fields }, first] = await Promise.all([listPortalViews(userId), portalViewFields(userId), firstWeekday()]);
  const saved = savedId ? (views.find((v) => v.id === savedId) ?? null) : null;
  const raw = saved ? saved.criteria : applied;
  const parsed = raw ? parseCriteria(raw, catalogue, {}) : null;
  const criteria: Criteria | null = parsed?.criteria ?? null;
  const active = Boolean(saved || criteria?.conditions.length);
  const filter: Where | null = active && criteria?.conditions.length ? criteriaWhere(criteria, catalogue, { now, zone: appTimeZone(), firstWeekday: first }) : null;
  const where: Prisma.RequestWhereInput | null = active ? { AND: [await portalVisibleWhere(userId), ...(filter ? [filter as Prisma.RequestWhereInput] : [])] } : null;
  const keep: Record<string, string> = saved ? { saved: saved.id } : active && criteria ? { [CRITERIA_PARAM]: criteriaParam(criteria) } : {};
  return {
    views,
    saved,
    missing: Boolean(savedId && !saved),
    criteria,
    dropped: parsed?.dropped ?? 0,
    active,
    where,
    keep,
    editing: Boolean(saved && sp.edit === "1"),
    fields,
    catalogue,
  };
}
