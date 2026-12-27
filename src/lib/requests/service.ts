// Request service: the only code that creates or changes requests.
// UI actions, bulk actions, inbound email and worker jobs all call these functions, so
// defaults, the priority matrix, business rules, auto-assign, SLA, history and notifications
// always run, inside one transaction.
import { holderEmailsByName } from "@/lib/org-roles";
import * as z from "zod";
import type { Prisma } from "@/generated/prisma/client";
import { nextCounters } from "./counters";
import { checkMove, moverOf, transitionsForTemplate } from "./life-cycle";
import { db } from "@/lib/db";
import { getSetting, type SettingValue } from "@/lib/settings";
import { refusedForSender, type RefusedFile } from "@/lib/mail/refused-files";
import { removeFiles, type StoredFile } from "@/lib/storage";
import { pickTechnician } from "./assign";
import { loadCalendar } from "./calendar";
import type { CriteriaSubject } from "./criteria";
import { isWithinBusinessHours } from "./business-hours";
import { diffRequest, recordHistory } from "./history";
import { leaveMove, movedHistory } from "./leave-delegation";
import { answerField, isAnswerField, type Answer } from "./catalog";
import { NOTIFY_INCLUDE, notifyRequest, type NotifiableRequest, pickedTechnicianEmails } from "./notify";
import { plainMentions, resolveMentions } from "./mentions";
import { applyCustomValues, CUSTOM_PREFIX, customSubject, diffCustomValues, parseValues, portalFormDefs, templateOverrides, type Audience, type CustomFieldDef, type CustomValues } from "./custom-fields";
import { collidingLines, collisionMessage } from "@/lib/edit-collisions";
import { requesterStatusName } from "@/lib/portal-history";
import { pickedUpMessage } from "@/lib/requests/pick-up";
import { itemFits } from "./category-choices";
import { placedCustomKeys, requesterFieldConfig, requesterLayoutOf, storedByField } from "./form-layout";
import { missingRequired, parseDefaults, parseFieldConfig, type FieldConfig } from "./form-fields";
import { baseState, effectiveConfig, evaluateFormRules, ruleFields, rulesFor, toFormRule, type FormValues } from "./form-rules";
import { formatRef } from "./ref";
import { replyOutcome, type ReplyOutcome } from "./reopen";
import { evaluateRules, type RuleOutcome, type SettableField } from "./rules";
import { activeSettable } from "@/lib/automation/active-values";
import { computeDueDates, matchSla, pauseClock, pickableSla, resumeClock, serviceSla, type SlaState } from "./sla";
import { maybeSendSurvey } from "./survey";
import { rcaAsked, rcaMissing, RCA_NEEDED, RCA_REQUESTER } from "./rca";
import { createApprovalStages, createTemplateTasks, planApprovals } from "./template-plan";
import { runTriggers } from "@/lib/automation/triggers";
import { runCustomActions } from "@/lib/automation/run";
import { requestCloseErrors } from "@/lib/closure-rules";
import { htmlFor } from "@/lib/rich-text/sanitize";
import { portalSiteWhere, requestCustomerId } from "@/lib/customers/service";
import { contractForRequest } from "@/lib/service-contracts/service";
import { madePictures, mailPictures, pictureRows, withPictures, type PostedPicture } from "@/lib/rich-text/picture-files";

type Tx = Prisma.TransactionClient;

/** Phase 169: the editor's formatting of the description and the resolution (sanitized HTML; null clears it). */
export type RequestHtml = { description?: string | null; resolution?: string | null };

/**
 * The formatting to store: kept only while its text is still the field's final text. A form
 * rule or business rule may have set another text, and then the plain one wins. Fields the
 * caller sent no HTML for are left to the database, which clears stale formatting itself.
 */
function htmlColumns(html: RequestHtml | undefined, values: Record<string, unknown>) {
  const out: { descriptionHtml?: string | null; resolutionHtml?: string | null } = {};
  for (const k of ["description", "resolution"] as const) {
    const h = html?.[k];
    if (h === undefined) continue;
    out[`${k}Html`] = htmlFor(String(values[k] ?? ""), h);
  }
  return out;
}

/** Phase 439: a late reply's new request was made by another reply meanwhile; this one belongs there. */
export class FollowUpExistsError extends Error {
  constructor(public requestId: string) {
    super("Another reply has already raised the new request.");
  }
}

export type Actor = { id: string | null; name: string; type: "user" | "system" };
export const SYSTEM_ACTOR: Actor = { id: null, name: "System", type: "system" };

export class RequestError extends Error {
  constructor(
    message: string,
    public fieldErrors?: Record<string, string[]>,
  ) {
    super(message);
  }
}

const optId = z.string().min(1).nullish();

export const RequestFieldsSchema = z.object({
  kind: z.enum(["INCIDENT", "SERVICE_REQUEST"]),
  templateId: optId,
  subject: z.string().trim().min(1, { error: "Enter a subject." }).max(250),
  description: z.string().max(50_000).nullish(),
  requesterId: z.string().min(1, { error: "Choose a requester." }),
  technicianId: optId,
  groupId: optId,
  siteId: optId,
  departmentId: optId,
  statusId: optId,
  priorityId: optId,
  impactId: optId,
  impactDetails: z.string().max(2000).nullish(),
  urgencyId: optId,
  levelId: optId,
  modeId: optId,
  requestTypeId: optId,
  categoryId: optId,
  subCategoryId: optId,
  itemId: optId,
  emailsToNotify: z.array(z.email()).max(20).optional(),
  resolution: z.string().max(50_000).nullish(),
  closureCodeId: optId,
  closureComments: z.string().max(5000).nullish(),
  /** Service requests: the SLA picked on the form (used when Request settings let people pick). */
  slaId: optId,
  /** The edit form: the dates a technician sets by hand (the SLA's computed due dates give way to them). */
  createdAt: z.date().optional(),
  responseDueAt: z.date().nullish(),
  resolutionDueAt: z.date().nullish(),
  /** Raw custom field input keyed by CustomField.key; validated by applyCustomValues. */
  customFields: z.record(z.string(), z.unknown()).optional(),
});
export type RequestFields = z.infer<typeof RequestFieldsSchema>;

/** The dates typed on the edit form (Phase 120) travel apart from the text and id fields, which a snapshot holds as strings. */
function splitDates<T extends { createdAt?: Date; responseDueAt?: Date | null; resolutionDueAt?: Date | null }>(o: T) {
  const { createdAt, responseDueAt, resolutionDueAt, ...rest } = o;
  return { dates: { createdAt, responseDueAt, resolutionDueAt }, rest };
}

/** Who is filling the form, which decides which custom fields apply and what is required. */
function audienceOf(actor: Actor, source?: "console" | "portal" | "email", explicit?: Audience): Audience {
  if (explicit) return explicit;
  if (actor.type === "system" || source === "email") return "system";
  return source === "portal" ? "portal" : "console";
}

async function customFieldDefs(tx: Tx): Promise<CustomFieldDef[]> {
  return tx.customField.findMany({ orderBy: [{ sortOrder: "asc" }, { label: "asc" }] });
}

export async function loadFormRules(tx: Tx | typeof db) {
  const rows = await tx.formRule.findMany({ where: { isActive: true, module: "REQUEST" }, orderBy: [{ sortOrder: "asc" }, { name: "asc" }] });
  return rows.map(toFormRule);
}

/**
 * Runs the form rules for a form submission. Fills go into `f` (standard fields) or the
 * custom input; a standard field the rules hide is reset through `dropHidden`. Returns the
 * template config with the rule outcome laid over it, and the custom input to validate.
 * Automation does not fill forms, so rules do not apply to it.
 */
async function applyFormRules(
  tx: Tx,
  audience: Audience,
  kind: "INCIDENT" | "SERVICE_REQUEST",
  templateId: string | null,
  config: FieldConfig,
  defs: CustomFieldDef[],
  f: Snapshot,
  customInput: Record<string, unknown>,
  dropHidden: (key: string) => void,
): Promise<{ config: FieldConfig; custom: Record<string, unknown> }> {
  if (audience === "system") return { config, custom: customInput };
  const rules = rulesFor(await loadFormRules(tx), kind, templateId);
  if (rules.length === 0) return { config, custom: customInput };
  const custom = { ...customInput };
  const values: FormValues = { ...(f as FormValues) };
  for (const [k, v] of Object.entries(custom)) {
    const checkbox = defs.find((d) => d.key === k)?.type === "CHECKBOX";
    // A ticked box posts "on"; conditions (and the browser) read it as "true".
    values[`cf.${k}`] = Array.isArray(v) ? v.map(String) : checkbox ? (v === "on" || v === "true" || v === true ? "true" : "") : v == null ? null : String(v);
  }
  const mandatory = new Set(defs.filter((d) => d.required).map((d) => `cf.${d.key}`));
  const out = evaluateFormRules(rules, values, baseState(config, ruleFields(rules), mandatory));
  for (const [k, v] of Object.entries(out.filled)) {
    if (k.startsWith("cf.")) custom[k.slice(3)] = v;
    else f[k] = v;
  }
  for (const [k, s] of Object.entries(out.state)) if (s.hidden && !k.startsWith("cf.")) dropHidden(k);
  return { config: effectiveConfig(config, out.state), custom };
}

/**
 * Required standard fields: all of them on the technician form; on the portal, those its
 * requester view lets the requester fill in (the description, on the usual portal form).
 */
/** The lookups a requester may post an id for, each checked to be an active row. */
const PORTAL_LOOKUPS: Record<string, string> = {
  requestTypeId: "requestType",
  impactId: "impact",
  urgencyId: "urgency",
  priorityId: "priority",
  siteId: "site",
  modeId: "mode",
  levelId: "level",
  groupId: "technicianGroup",
  categoryId: "category",
  subCategoryId: "subCategory",
  itemId: "item",
};

/**
 * The portal: what the requester view let the requester pick is checked here, since the lists
 * the browser showed are no guard. An id must be an active row; a status an open one (a request
 * is never raised completed); a technician an active technician, of the group when one is set.
 * Phase 490: an item must be offered on this kind of request, and a site be one the people may pick.
 */
async function checkPortalChoices(tx: Tx, posted: Set<string>, f: Snapshot, kind: "INCIDENT" | "SERVICE_REQUEST", people: string[]) {
  const refuse = (field: string, message: string) => new RequestError("Check the highlighted fields.", { [field]: [message] });
  const delegates = tx as unknown as Record<string, { findFirst: (args: object) => Promise<unknown> }>;
  for (const [field, model] of Object.entries(PORTAL_LOOKUPS)) {
    if (!posted.has(field) || !f[field]) continue;
    if (!(await delegates[model].findFirst({ where: { id: String(f[field]), isActive: true }, select: { id: true } }))) throw refuse(field, "Choose one of the choices.");
  }
  if (posted.has("itemId") && f.itemId) {
    const item = await tx.item.findUnique({ where: { id: String(f.itemId) }, select: { kind: true } });
    if (!item || !itemFits(item, kind)) throw refuse("itemId", "Choose one of the choices.");
  }
  if (posted.has("siteId") && f.siteId) {
    if (!(await tx.site.findFirst({ where: { AND: [await portalSiteWhere(tx, people), { id: String(f.siteId) }] }, select: { id: true } }))) throw refuse("siteId", "Choose one of the choices.");
  }
  if (posted.has("statusId") && f.statusId) {
    const status = await tx.status.findFirst({ where: { id: String(f.statusId), isActive: true }, select: { statusType: true } });
    if (!status || status.statusType === "COMPLETED") throw refuse("statusId", "Choose an open status.");
  }
  if (posted.has("technicianId") && f.technicianId) {
    const tech = await tx.user.findFirst({
      where: { id: String(f.technicianId), isActive: true, userType: "TECHNICIAN", ...(f.groupId ? { technicianGroups: { some: { groupId: String(f.groupId) } } } : {}) },
      select: { id: true },
    });
    if (!tech) throw refuse("technicianId", f.groupId ? "Choose a technician of the group." : "Choose one of the technicians.");
  }
}

function requiredErrors(audience: Audience, config: FieldConfig, values: Snapshot, portalFields: readonly string[] = ["description"]) {
  if (audience === "console") return missingRequired(config, values);
  if (audience === "portal") return missingRequired(Object.fromEntries(portalFields.filter((k) => config[k]).map((k) => [k, config[k]])), values);
  return {};
}

/**
 * Phase 490: the portal does not insist on a choice where there is none to make: a sub category or
 * item under a parent that offers none (of this kind), or a site when the person has none to pick.
 */
async function dropUnanswerable(tx: Tx, missing: Record<string, string[]>, f: Snapshot, kind: "INCIDENT" | "SERVICE_REQUEST", people: string[]) {
  const any = async (row: Promise<unknown>) => Boolean(await row);
  const noSubs = (missing.subCategoryId || missing.itemId) && f.categoryId && !f.subCategoryId && !(await any(tx.subCategory.findFirst({ where: { categoryId: String(f.categoryId), isActive: true }, select: { id: true } })));
  if (noSubs) {
    delete missing.subCategoryId;
    delete missing.itemId;
  }
  if (missing.itemId && f.subCategoryId && !(await any(tx.item.findFirst({ where: { subCategoryId: String(f.subCategoryId), isActive: true, OR: [{ kind: null }, { kind }] }, select: { id: true } })))) delete missing.itemId;
  if (missing.siteId && !(await any(tx.site.findFirst({ where: await portalSiteWhere(tx, people), select: { id: true } })))) delete missing.siteId;
}
export type RequestPatch = Partial<Omit<RequestFields, "kind" | "templateId">> & { kind?: RequestFields["kind"] };

const SETTABLE_KEYS: SettableField[] = [
  "groupId", "technicianId", "priorityId", "statusId", "categoryId", "subCategoryId", "itemId",
  "levelId", "impactId", "urgencyId", "requestTypeId", "siteId",
];
/** Fields whose change can make a different SLA match. */
const SLA_FIELDS = ["priorityId", "categoryId", "subCategoryId", "itemId", "groupId", "siteId", "urgencyId", "impactId", "requestTypeId", "levelId", "kind"];

type Snapshot = Record<string, string | string[] | null | undefined>;

/** What conditions see: the standard fields, the requester's email and additional fields as cf.<key>. */
function criteriaSubject(r: Snapshot, requesterEmail?: string | null, custom: CustomValues = {}): CriteriaSubject {
  const out: Record<string, string | string[] | null> = {};
  for (const [k, v] of Object.entries(r)) if (!Array.isArray(v)) out[k] = v ?? null;
  out.requesterEmail = requesterEmail ?? null;
  // The To and Cc of the email that raised it (lists of addresses).
  out.to = Array.isArray(r.emailTo) ? r.emailTo : [];
  out.cc = Array.isArray(r.emailCc) ? r.emailCc : [];
  return { ...out, ...customSubject(custom) } as CriteriaSubject;
}

async function statusByKey(tx: Tx, key: string) {
  const s = await tx.status.findUnique({ where: { systemKey: key } });
  if (!s) throw new Error(`Missing system status "${key}". Run the seed.`);
  return s;
}

/** Validates that sub category / item belong to the chosen parents. */
async function checkCategoryChain(tx: Tx, f: Snapshot) {
  if (f.subCategoryId) {
    const sub = await tx.subCategory.findUnique({ where: { id: String(f.subCategoryId) } });
    if (!sub || sub.categoryId !== f.categoryId) throw new RequestError("Invalid sub category.", { subCategoryId: ["Pick a sub category of the chosen category."] });
  }
  if (f.itemId) {
    const item = await tx.item.findUnique({ where: { id: String(f.itemId) } });
    if (!item || item.subCategoryId !== f.subCategoryId) throw new RequestError("Invalid item.", { itemId: ["Pick an item of the chosen sub category."] });
  }
}

async function matrixPriority(tx: Tx, impactId?: string | null, urgencyId?: string | null) {
  if (!impactId || !urgencyId) return null;
  const cell = await tx.priorityMatrix.findUnique({ where: { impactId_urgencyId: { impactId, urgencyId } } });
  return cell?.priorityId ?? null;
}

export async function runRules(
  tx: Tx,
  event: "create" | "update" | "delete",
  kind: "INCIDENT" | "SERVICE_REQUEST",
  siteId: string | null,
  subject: CriteriaSubject,
  current: Snapshot,
  now: Date,
): Promise<RuleOutcome> {
  const rules = await tx.businessRule.findMany({
    where: {
      isActive: true,
      ...(event === "create" ? { onCreate: true } : event === "update" ? { onUpdate: true } : { onDelete: true }),
      AND: [{ OR: [{ kind: null }, { kind }] }, { OR: [{ siteId: null }, ...(siteId ? [{ siteId }] : [])] }],
    },
    orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }],
  });
  if (rules.length === 0) return { set: {}, notifications: [], applied: [], custom: [] };
  const needsCalendar = rules.some((r) => r.executeDuring !== "ANY");
  const cal = needsCalendar ? await loadCalendar(siteId, tx) : null;
  const inHours = cal ? isWithinBusinessHours(now, cal) : true;
  const eligible = rules.filter(
    (r) => r.executeDuring === "ANY" || (r.executeDuring === "WITHIN_HOURS" ? inHours : !inHours),
  );
  const currentSettable = Object.fromEntries(SETTABLE_KEYS.map((k) => [k, (current[k] as string | null) ?? null]));
  const outcome = evaluateRules(eligible, subject, currentSettable);
  // Phase 298: a rule sets only values still switched on (a technician: an active technician).
  return { ...outcome, set: (await activeSettable(tx, outcome.set)).set };
}

/**
 * Email addresses for notification targets: "requester", "technician", "group", "role:Name",
 * an email address, or a user id. Used by business rules and custom actions.
 */
export async function resolveTargets(tx: Tx, request: NotifiableRequest, targets: string[]) {
  const addresses: string[] = [];
  for (const target of targets) {
    if (target === "requester") addresses.push(request.requester.email);
    else if (target === "technician" && request.technician) addresses.push(request.technician.email);
    else if (target === "group" && request.groupId) addresses.push(...(await groupAddresses(tx, request.groupId)));
    else if (target.toLowerCase().startsWith("role:")) {
      const ctx = { siteId: request.siteId ?? null, departmentId: request.departmentId ?? null, groupId: request.groupId ?? null };
      addresses.push(...(await holderEmailsByName(tx, [target.slice(5).trim()], ctx)));
    } else if (target.includes("@")) addresses.push(target);
    else {
      const u = await tx.user.findUnique({ where: { id: target }, select: { email: true, isActive: true } });
      if (u?.isActive) addresses.push(u.email);
    }
  }
  return addresses;
}

/** Custom actions asked for by business rules, run after the change is committed (as triggers are). */
export async function runRuleActions(list: RuleOutcome["custom"], requestId: string, actor: Actor) {
  for (const c of list) await runCustomActions(c.actionIds, requestId, actor, `Business rule "${c.rule}"`);
}

export async function sendRuleNotifications(
  tx: Tx,
  outcome: RuleOutcome,
  request: NotifiableRequest,
  prefixes: SettingValue<"requests">,
) {
  for (const n of outcome.notifications) {
    const addresses = await resolveTargets(tx, request, n.to);
    await notifyRequest(tx, "business_rule", request, addresses, prefixes, {}, { overrideSubject: n.subject, overrideBody: n.body });
  }
}

/**
 * Business rules that run when a request is deleted: their emails go now; an abort (from a
 * person, not the system) is returned so the request stays; custom actions are returned to
 * run once the request is in the trash. Field changes do not apply to a request being deleted.
 */
export async function deleteRules(tx: Tx, id: string, actor: Actor, now = new Date()) {
  const r = await tx.request.findUnique({ where: { id }, include: { requester: { select: { email: true } } } });
  const subject = r ? await subjectForRequest(tx, id) : null;
  if (!r || !subject) return { applied: [] as string[], custom: [] as RuleOutcome["custom"], abort: undefined };
  const outcome = await runRules(tx, "delete", r.kind, r.siteId, subject, r as unknown as Snapshot, now);
  const abort = outcome.abort && actor.type === "user" ? outcome.abort : undefined;
  if (!abort && outcome.notifications.length) await sendRuleNotifications(tx, outcome, await loadNotifiable(tx, id), await getSetting("requests", tx));
  return { applied: outcome.applied, custom: abort ? [] : outcome.custom, abort };
}

/** What triggers and timers evaluate their conditions against: the request as it is now. */
export async function subjectForRequest(tx: Tx, id: string): Promise<CriteriaSubject | null> {
  const r = await tx.request.findUnique({ where: { id }, include: { requester: { select: { email: true } } } });
  if (!r) return null;
  const { requester, customFields, ...rest } = r;
  return criteriaSubject(rest as unknown as Snapshot, requester.email, parseValues(customFields));
}

/** Group email if set, otherwise every active member. */
export async function groupAddresses(tx: Tx | typeof db, groupId: string) {
  const group = await tx.technicianGroup.findUnique({
    where: { id: groupId },
    include: { members: { include: { user: { select: { email: true, isActive: true } } } } },
  });
  if (!group) return [];
  if (group.email) return [group.email];
  return group.members.filter((m) => m.user.isActive).map((m) => m.user.email);
}

/**
 * Who hears of a group's requests for one of its three notices (Setup > Technician groups):
 * nobody when the group has it off; else the technicians it picked, while they are active
 * members; else, with nobody picked, the group's email or all its active members.
 */
export async function groupNoticeAddresses(tx: Tx | typeof db, groupId: string, notice: "new" | "updated" | "unpicked") {
  const g = await tx.technicianGroup.findUnique({ where: { id: groupId }, include: { members: { include: { user: { select: { email: true, isActive: true } } } } } });
  if (!g) return [];
  const [on, ids] = notice === "new" ? [g.notifyNew, g.notifyNewIds] : notice === "updated" ? [g.notifyUpdated, g.notifyUpdatedIds] : [g.notifyUnpicked, g.notifyUnpickedIds];
  if (!on) return [];
  if (!ids.length) return g.email ? [g.email] : g.members.filter((m) => m.user.isActive).map((m) => m.user.email);
  return g.members.filter((m) => m.user.isActive && ids.includes(m.userId)).map((m) => m.user.email);
}

/**
 * Starts the approvals a request's template asks for, as raising it does, for a request
 * whose approvals waited (for its editor's update). Nothing when the template has none or
 * the request already has approval stages.
 */
export async function startTemplateApprovals(tx: Tx, requestId: string) {
  const r = await tx.request.findUniqueOrThrow({
    where: { id: requestId },
    select: { siteId: true, departmentId: true, groupId: true, template: true, requester: { select: { id: true, reportingToId: true, departmentId: true } }, _count: { select: { approvalStages: true } } },
  });
  if (!r.template || r._count.approvalStages) return;
  const plan = await planApprovals(tx, r.template, r.requester, { siteId: r.siteId, departmentId: r.departmentId, groupId: r.groupId });
  if (!plan.configured) return;
  const settings = await getSetting("requests", tx);
  await tx.request.update({ where: { id: requestId }, data: { approvalStatus: "PENDING" } });
  if (plan.missing) {
    await tx.requestComment.create({
      data: { requestId, kind: "NOTE", isPublic: false, body: "This request needs approval, but no approver could be found (for example, the requester has no manager on record). Add approvers on the Approvals tab." },
    });
    await recordHistory(tx, requestId, SYSTEM_ACTOR, "approval.missing_approver");
    await notifyMissingApprovers(tx, await loadNotifiable(tx, requestId), settings);
    return;
  }
  await createApprovalStages(tx, requestId, plan.stages);
  await recordHistory(tx, requestId, SYSTEM_ACTOR, "approval.submitted", { stages: plan.stages.length });
  const pending = (await getSetting("approvals", tx)).pendingStatus;
  if (pending) await updateRequest(requestId, { statusId: (await statusByKey(tx, pending)).id }, SYSTEM_ACTOR, { tx, freeMove: true, reason: "Waiting for approval", quietStatus: true });
  const full = await loadNotifiable(tx, requestId);
  const approvers = await tx.user.findMany({ where: { id: { in: plan.stages[0] } }, select: { email: true } });
  await notifyRequest(tx, "approval.requested.approver", full, approvers.map((a) => a.email), settings, { "actor.name": "Service Desk" });
}

/** The template's approval workflow found nobody to ask: the request's people and those picked hear. */
async function notifyMissingApprovers(tx: Tx, full: NotifiableRequest, settings: SettingValue<"requests">) {
  const own = full.technician ? [full.technician.email] : full.groupId ? await groupAddresses(tx, full.groupId) : [];
  await notifyRequest(tx, "approval.missing", full, [...own, ...(await pickedTechnicianEmails(tx, "approval.missing", null))], settings);
}

async function loadNotifiable(tx: Tx, id: string) {
  return tx.request.findUniqueOrThrow({ where: { id }, include: NOTIFY_INCLUDE });
}

// ---------------------------------------------------------------------------
// Create
// ---------------------------------------------------------------------------

export async function createRequest(
  input: RequestFields,
  actor: Actor,
  options: {
    source?: "console" | "portal" | "email";
    files?: StoredFile[];
    answers?: { id: string; label: string; value: string }[];
    /** Overrides the audience derived from the actor and source (see audienceOf). */
    audience?: Audience;
    /** The request editor the requester named, when the template has the Editor field. */
    editorId?: string | null;
    /** Raised by email: the addresses the email was sent to and copied to. */
    /** Phase 448: `messageId` and `subject` are the email's own: the answers go out in its thread. */
    /** Phase 504: `refusedFiles` came with the email and were not kept: the first mail back says so. */
    email?: { to: string[]; cc: string[]; messageId?: string | null; subject?: string; refusedFiles?: RefusedFile[] };
    /** The portal: the standard fields the template's requester view let the requester fill in. */
    portalFields?: readonly string[];
    /** The rich-text editor's formatting (Phase 169). */
    html?: RequestHtml;
    /** Phase 439: raised by `writer`'s late reply to this closed request. The files stay when it fails: the caller puts them elsewhere. */
    followUpOf?: { id: string; writer: string };
  } = {},
) {
  const parsed = RequestFieldsSchema.safeParse(input);
  if (!parsed.success) throw new RequestError("Check the highlighted fields.", z.flattenError(parsed.error).fieldErrors);
  const data = parsed.data;
  const audience = audienceOf(actor, options.source, options.audience);
  const followUpOf = options.followUpOf;

  let ruleActions: RuleOutcome["custom"] = [];
  try {
    const saved = await db.$transaction(async (tx) => {
      const now = new Date();
      // Sequential: a transaction runs on one connection.
      const settings = await getSetting("requests", tx);
      const assignSettings = await getSetting("autoAssign", tx);
      // Phase 439: one new request per closed one. The lock makes a second reply wait, then find it.
      if (followUpOf) {
        await tx.$queryRaw`SELECT "id" FROM "Request" WHERE "id" = ${followUpOf.id} FOR UPDATE`;
        const made = await tx.request.findFirst({ where: { followUpOfId: followUpOf.id, isDeleted: false }, orderBy: { number: "desc" }, select: { id: true } });
        if (made) throw new FollowUpExistsError(made.id);
      }

      const template = data.templateId
        ? await tx.requestTemplate.findUnique({ where: { id: data.templateId } })
        : await tx.requestTemplate.findFirst({ where: { kind: data.kind, isDefault: true, isActive: true } });
      const defaults: Snapshot = { ...parseDefaults(template?.defaults) };
      if (typeof defaults.emailsToNotify === "string") {
        defaults.emailsToNotify = defaults.emailsToNotify.split(/[,;\s]+/).filter(Boolean);
      }
      delete defaults.subject; // the subject always comes from the form

      const requester = await tx.user.findUnique({ where: { id: data.requesterId } });
      if (!requester || !requester.isActive) throw new RequestError("Choose an active requester.", { requesterId: ["Choose an active requester."] });

      // Template defaults fill anything the form left empty. A new request's dates are its own.
      const { customFields: customInput, ...fields } = splitDates(data).rest;
      const f: Snapshot = { ...fields };
      const addresses = (list: string[] = []) => [...new Set(list.map((a) => a.trim().toLowerCase()).filter(Boolean))].slice(0, 50);
      f.emailTo = addresses(options.email?.to);
      f.emailCc = addresses(options.email?.cc);
      for (const [k, v] of Object.entries(defaults)) if ((f[k] === undefined || f[k] === null || f[k] === "") && v) f[k] = v;
      // Form rules run again here so the browser cannot skip them; then required fields. Those
      // apply to the forms: email and automation cannot fill fields in.
      // Phase 490: the portal's form has the fields its requester view gives it, and the view's own mandatory ones.
      const view = audience === "portal" ? requesterLayoutOf(template?.requesterLayout) : null;
      const allDefs = await customFieldDefs(tx);
      const defs = view ? portalFormDefs(allDefs, placedCustomKeys(view)) : allDefs;
      const templateConfig = parseFieldConfig(template?.fieldConfig);
      const people = [...new Set([requester.id, ...(actor.id ? [actor.id] : [])])];
      const form = await applyFormRules(tx, audience, data.kind, template?.id ?? null, view ? requesterFieldConfig(templateConfig, view) : templateConfig, defs, f, customInput ?? {}, (k) => {
        f[k] = (defaults[k] as string | undefined) ?? null;
      });
      // The portal: a field the template hides (and no rule shows) keeps its default, whatever was posted.
      if (audience === "portal") for (const k of options.portalFields ?? []) if (form.config[k]?.hidden) f[k] = defaults[k] ?? null;
      const missing = requiredErrors(audience, form.config, f, options.portalFields);
      if (view) await dropUnanswerable(tx, missing, f, data.kind, people);
      const custom = applyCustomValues(defs, form.custom, {
        audience,
        overrides: templateOverrides(form.config),
        category: audience === "system" ? undefined : { id: (f.categoryId as string | null) ?? null, changed: true },
      });
      Object.assign(missing, custom.errors);
      if (Object.keys(missing).length) throw new RequestError("Fill in the required fields.", missing);
      f.siteId ??= requester.siteId;
      f.departmentId ??= requester.departmentId;
      // Phase 421: the customer the request is for: the requester's, else their site's. Rules and SLAs can test it.
      f.customerId = await requestCustomerId(tx, requester.customerId, (f.siteId as string | null) ?? null);
      // Phase 423: the service contract in force for that customer and site. Rules and SLAs can test it.
      f.serviceContractId = await contractForRequest(tx, f.customerId as string | null, (f.siteId as string | null) ?? null, now);

      // The request editor (the template's Editor field): someone who is not a technician and
      // not the requester. The request then waits On Hold for their update, and template
      // approvals start only once they have given it.
      const editorField = template?.editorField ?? "off";
      if (editorField === "required" && audience === "portal" && !options.editorId) throw new RequestError("Name the person who fills in the details.", { editorId: ["Name the person who fills in the details."] });
      const editor = options.editorId && editorField !== "off" ? await tx.user.findUnique({ where: { id: options.editorId }, select: { id: true, name: true, email: true, isActive: true, userType: true } }) : null;
      if (options.editorId && editorField !== "off" && (!editor?.isActive || editor.userType === "TECHNICIAN" || editor.id === requester.id)) {
        throw new RequestError("Choose someone else to fill in the details.", { editorId: ["Choose someone else to fill in the details."] });
      }

      // Template approvals are planned up front so the request starts in the waiting status.
      const plan = await planApprovals(tx, template, requester, {
        siteId: (f.siteId as string | null) ?? null,
        departmentId: (f.departmentId as string | null) ?? null,
        groupId: (f.groupId as string | null) ?? null,
      });
      if (plan.configured && !editor) {
        const approvalSettings = await getSetting("approvals", tx);
        if (approvalSettings.pendingStatus) f.statusId = (await statusByKey(tx, approvalSettings.pendingStatus)).id;
      }
      if (editor) f.statusId = (await statusByKey(tx, "on_hold")).id;
      if (!f.statusId) f.statusId = (await statusByKey(tx, "open")).id;
      if (!f.modeId && options.source) {
        const key = options.source === "console" ? "web" : options.source;
        f.modeId = (await tx.mode.findUnique({ where: { systemKey: key } }))?.id ?? null;
      }

      // The portal: a template's default sub category or item that does not belong to the
      // category the requester picked is dropped, not refused (the requester cannot change it).
      if (audience === "portal") {
        const posted = new Set<string>(options.portalFields ?? []);
        await checkPortalChoices(tx, posted, f, data.kind, people);
        if (f.subCategoryId && !posted.has("subCategoryId")) {
          const sub = await tx.subCategory.findUnique({ where: { id: String(f.subCategoryId) }, select: { categoryId: true } });
          if (sub?.categoryId !== f.categoryId) f.subCategoryId = null;
        }
        if (f.itemId && !posted.has("itemId")) {
          const item = await tx.item.findUnique({ where: { id: String(f.itemId) }, select: { subCategoryId: true } });
          if (item?.subCategoryId !== f.subCategoryId) f.itemId = null;
        }
      }

      // Category defaults.
      if (f.categoryId && (!f.groupId || !f.technicianId)) {
        const cat = await tx.category.findUnique({ where: { id: String(f.categoryId) } });
        // Phase 298: only defaults still switched on (a technician: an active technician).
        const defaults = (await activeSettable(tx, { groupId: cat?.defaultGroupId ?? null, technicianId: cat?.defaultTechnicianId ?? null })).set;
        f.groupId ??= defaults.groupId ?? null;
        f.technicianId ??= defaults.technicianId ?? null;
      }
      await checkCategoryChain(tx, f);

      // Priority matrix: only a priority the user chose explicitly may override it.
      const computed = await matrixPriority(tx, f.impactId as string, f.urgencyId as string);
      if (computed && !(data.priorityId && settings.allowPriorityOverride)) f.priorityId = computed;

      // Business rules, then auto-assign.
      const rules = await runRules(tx, "create", data.kind, (f.siteId as string) ?? null, criteriaSubject(f, requester.email, custom.values), f, now);
      // A rule may refuse the request (people's actions only; system jobs are never stopped).
      if (rules.abort && actor.type === "user") throw new RequestError(rules.abort.message);
      Object.assign(f, rules.set);
      ruleActions = rules.custom;
      const auto = await pickTechnician(
        tx,
        assignSettings,
        "create",
        { kind: data.kind, groupId: (f.groupId as string) ?? null, technicianId: (f.technicianId as string) ?? null },
        criteriaSubject(f, requester.email, custom.values),
        now,
      );
      if (auto) f.technicianId = auto;

      // SLA.
      let status = await tx.status.findUniqueOrThrow({ where: { id: String(f.statusId) } });
      // Phase 450: one a template or a business rule makes closed at once waits, resolved, for its RCA report.
      if (status.systemKey === "closed" && (await rcaAsked(tx, { kind: data.kind, mergedIntoId: null, approvalStatus: "NOT_CONFIGURED" }))) {
        status = await statusByKey(tx, "resolved");
        f.statusId = status.id;
      }
      // Service requests may take the SLA picked on the form (Request settings).
      const srMode = data.kind === "SERVICE_REQUEST" ? settings.srSlaMode : "CONDITION";
      const pickedSla = srMode === "CONDITION" ? null : await pickableSla(tx, data.slaId, (f.siteId as string) ?? null);
      if (data.slaId && srMode !== "CONDITION" && !pickedSla) throw new RequestError("Check the highlighted fields.", { slaId: ["Choose an active service request SLA."] });
      const matched = srMode === "USER" ? null : await matchSla(tx, data.kind, (f.siteId as string) ?? null, criteriaSubject(f, requester.email, custom.values), (f.serviceContractId as string | null) ?? null);
      const { sla, chosen: slaChosen } = serviceSla(srMode, settings.srSlaConditionWins, pickedSla, matched);
      const cal = await loadCalendar((f.siteId as string) ?? null, tx);
      let slaState: SlaState | null = sla
        ? { ...computeDueDates(now, sla, cal), firstRespondedAt: null, slaPausedAt: null, slaRemainingMinutes: null, slaResponseRemainingMinutes: null }
        : null;
      if (slaState && status.stopTimer) slaState = { ...slaState, ...pauseClock(slaState, now, sla, cal) };

      // Phase 258: a technician on leave at the date the Delegation settings name does not get it
      // (the group hears of it instead). The due date is known only now, after the SLA.
      const leave = await leaveMove(tx, (f.technicianId as string) ?? null, { createdAt: now, dueAt: slaState?.resolutionDueAt ?? null, at: now });
      if (leave) f.technicianId = leave.toId;

      const [{ nextval }] = await tx.$queryRaw<{ nextval: bigint }[]>`SELECT nextval('request_number_seq')`;

      const created = await tx.request.create({
        data: {
          number: Number(nextval),
          kind: data.kind,
          subject: data.subject,
          description: (f.description as string) ?? null,
          ...htmlColumns(options.html, { description: f.description, resolution: data.resolution }),
          templateId: template?.id ?? null,
          requesterId: requester.id,
          createdById: actor.id,
          technicianId: (f.technicianId as string) ?? null,
          groupId: (f.groupId as string) ?? null,
          groupSince: f.groupId ? new Date() : null,
          siteId: (f.siteId as string) ?? null,
          customerId: (f.customerId as string) ?? null,
          serviceContractId: (f.serviceContractId as string) ?? null,
          departmentId: (f.departmentId as string) ?? null,
          statusId: status.id,
          priorityId: (f.priorityId as string) ?? null,
          impactId: (f.impactId as string) ?? null,
          impactDetails: (f.impactDetails as string) ?? null,
          urgencyId: (f.urgencyId as string) ?? null,
          levelId: (f.levelId as string) ?? null,
          modeId: (f.modeId as string) ?? null,
          requestTypeId: (f.requestTypeId as string) ?? null,
          categoryId: (f.categoryId as string) ?? null,
          subCategoryId: (f.subCategoryId as string) ?? null,
          itemId: (f.itemId as string) ?? null,
          emailsToNotify: (f.emailsToNotify as string[] | undefined) ?? [],
          emailTo: f.emailTo as string[],
          emailCc: f.emailCc as string[],
          // Phase 448: what its mails go by, whatever its subject is changed to later.
          mailSubject: (options.email?.subject || data.subject).slice(0, 500),
          mailMessageId: options.email?.messageId ?? null,
          resolution: data.resolution ?? null,
          customFields: custom.values,
          slaId: sla?.id ?? null,
          slaChosen,
          ...(slaState ?? {}),
          resolvedAt: status.statusType === "COMPLETED" ? now : null,
          answers: options.answers?.length ? options.answers : undefined,
          approvalStatus: plan.configured && !editor ? "PENDING" : undefined,
          editorId: editor?.id ?? null,
          editorWaitingSince: editor ? now : null,
          followUpOfId: followUpOf?.id ?? null,
          attachments: options.files?.length
            ? { create: options.files.map((file) => ({ ...file, uploadedById: actor.id })) }
            : undefined,
        },
      });

      await recordHistory(tx, created.id, actor, "request.created", {
        source: options.source ?? "console",
        rulesApplied: rules.applied,
        autoAssigned: Boolean(auto),
        sla: sla?.name ?? null,
      });
      if (leave) await recordHistory(tx, created.id, SYSTEM_ACTOR, "request.delegated", movedHistory(leave));
      if (followUpOf) {
        const old = await tx.request.findUniqueOrThrow({ where: { id: followUpOf.id }, select: { number: true, kind: true } });
        await recordHistory(tx, created.id, SYSTEM_ACTOR, "request.follow_up_of", { title: formatRef(old, settings) });
        await recordHistory(tx, followUpOf.id, SYSTEM_ACTOR, "request.follow_up_raised", { title: formatRef(created, settings) });
      }

      // Template tasks and approvals, in the same transaction as the request.
      await createTemplateTasks(tx, created.id, "create");
      if (editor) {
        await recordHistory(tx, created.id, SYSTEM_ACTOR, "request.editor_waiting", { reason: `Waiting for ${editor.name}` });
      } else if (plan.configured && !plan.missing) {
        await createApprovalStages(tx, created.id, plan.stages);
        await recordHistory(tx, created.id, SYSTEM_ACTOR, "approval.submitted", { stages: plan.stages.length });
      } else if (plan.missing) {
        await tx.requestComment.create({
          data: {
            requestId: created.id,
            kind: "NOTE",
            isPublic: false,
            body: "This request needs approval, but no approver could be found (for example, the requester has no manager on record). Add approvers on the Approvals tab.",
          },
        });
        await recordHistory(tx, created.id, SYSTEM_ACTOR, "approval.missing_approver");
      }

      const full = await loadNotifiable(tx, created.id);
      if (editor) {
        const who = { "actor.name": actor.name, "editor.name": editor.name };
        await notifyRequest(tx, "request.editor.waiting.editor", full, [editor.email], settings, who);
        await notifyRequest(tx, "request.editor.waiting.requester", full, [full.requester.email], settings, who);
      } else if (plan.configured && !plan.missing) {
        const approvers = await tx.user.findMany({ where: { id: { in: plan.stages[0] } }, select: { email: true } });
        await notifyRequest(tx, "approval.requested.approver", full, approvers.map((a) => a.email), settings, { "actor.name": "Service Desk" });
      } else if (plan.missing) {
        await notifyMissingApprovers(tx, full, settings);
      }
      // Phase 439: a request made by a late reply has a mail of its own; while that is off, the
      // usual one still gives the number. Someone else who wrote it hears by a mail in their name.
      const byName = { "actor.name": actor.name };
      const writer = followUpOf && followUpOf.writer.toLowerCase() !== full.requester.email.toLowerCase() ? followUpOf.writer.toLowerCase() : null;
      const whose = { ...byName, "reply.whose": writer ? `a reply from ${actor.name}` : "your reply" };
      const refused = { lastLine: refusedForSender(options.email?.refusedFiles ?? []) };
      const followed = followUpOf ? await notifyRequest(tx, "request.followup.requester", full, [full.requester.email], settings, whose, writer ? {} : refused) : [];
      if (!followed.length) await notifyRequest(tx, "request.created.requester", full, [full.requester.email], settings, byName, writer ? {} : refused);
      if (writer) followed.push(...(await notifyRequest(tx, "request.followup.requester", full, [writer], settings, { ...whose, "requester.name": actor.name, "reply.whose": "your reply" }, refused)));
      const copied = full.emailsToNotify.filter((e) => !followed.includes(e.toLowerCase()));
      if (copied.length) await notifyRequest(tx, "request.created.cc", full, copied, settings, byName);
      let told: string[] = [];
      if (full.technicianId && full.technicianId !== actor.id) {
        told = await notifyRequest(tx, "request.assigned.technician", full, [full.technician?.email], settings, { "actor.name": actor.name });
      } else if (!full.technicianId && full.groupId) {
        told = await notifyRequest(tx, "request.created.group", full, await groupNoticeAddresses(tx, full.groupId, "new"), settings, { "actor.name": actor.name });
      }
      // The technicians picked on the rule, unless they just heard of it above.
      const picked = (await pickedTechnicianEmails(tx, "request.created.picked", actor.id)).filter((e) => !told.includes(e.toLowerCase()));
      await notifyRequest(tx, "request.created.picked", full, picked, settings, { "actor.name": actor.name });
      await sendRuleNotifications(tx, rules, full, settings);
      return full;
    });
    await runRuleActions(ruleActions, saved.id, actor);
    await runTriggers("create", saved.id, actor);
    return saved;
  } catch (err) {
    if (options.files?.length && !followUpOf) await removeFiles(options.files);
    throw err;
  }
}

// ---------------------------------------------------------------------------
// Update
// ---------------------------------------------------------------------------

export async function updateRequest(
  id: string,
  patch: RequestPatch,
  actor: Actor,
  options: {
    reason?: string;
    tx?: Tx;
    audience?: Audience;
    /** A full edit-form submission: run form rules and required checks. */
    form?: boolean;
    /** The portal's edit form: the fields the requester view let the requester change; their choices are checked as on a new request. */
    portalFields?: readonly string[];
    /** The portal's edit form: the service's answers as edited (replacing the stored ones) and files added. */
    answers?: Answer[];
    files?: StoredFile[];
    /** A built-in flow (merge, approval, portal close) that is not held to the life cycle. */
    freeMove?: boolean;
    /**
     * Phase 269: `reason` is a person's own comment on the update (the properties' Comments): kept in
     * the history even when nothing else changed, rather than lost.
     */
    keepComment?: boolean;
    /** The technician confirmed the requester accepted the fix (closure rule "confirm acknowledgement"). */
    acknowledged?: boolean;
    /** First Call Resolution as the person closing the request ticked it (else worked out from reopenings and reassignments). */
    firstCallResolved?: boolean;
    /** An edit made by automation: triggers do not fire again for it. */
    noTriggers?: boolean;
    /** No "Status changed" mail to the requester: the caller's own mails say what happened. */
    quietStatus?: boolean;
    /** The rich-text editor's formatting (Phase 169); saved even when only the formatting changed. */
    html?: RequestHtml;
    /** Phase 447: no "assigned" mails (technician and requester): an escalation's own mail tells the new technician. */
    quietAssign?: boolean;
    /** Phase 259: a hand-off to a backup already decided: the backup is not checked again (one hop). */
    noLeaveMove?: boolean;
    /**
     * Phase 273: the newest history entry the edit page had seen when drawn. A save that would change
     * a field someone changed after it is refused (fieldErrors.overwrite names them), so a page opened
     * before their change does not put the old value back. Left out to save anyway.
     */
    unseenSince?: Date;
    /** The zone the refusal's times are written in (the person's). */
    zone?: string;
    /**
     * Phase 305: Pick up. The request is taken only while it has no technician (or already has the
     * person): one someone else holds is refused, naming them. The row is locked first (as for every
     * save), so of two people picking it up at once the second finds it taken.
     */
    pickUp?: boolean;
  } = {},
) {
  let ruleActions: RuleOutcome["custom"] = [];
  const run = async (tx: Tx) => {
    // Phase 397: a save writes every field from what it reads here, so of two saves at the same moment
    // the second waits for the first and reads what it left; without this it would put the first's
    // changes back. NO KEY UPDATE is the lock the update below takes anyway: a plain FOR UPDATE would
    // also wait for any transaction adding a row to the request (a comment, a file, time), and two of
    // those could then wait for each other.
    await tx.$queryRaw`SELECT id FROM "Request" WHERE id = ${id} FOR NO KEY UPDATE`;
    const now = new Date();
    if (options.pickUp) {
      const held = await tx.request.findUnique({ where: { id }, select: { technician: { select: { id: true, name: true } } } });
      if (held?.technician && held.technician.id !== actor.id) throw new RequestError(pickedUpMessage(held.technician.name));
    }
    const settings = await getSetting("requests", tx);
    const closure = await getSetting("closure", tx);
    const assignSettings = await getSetting("autoAssign", tx);
    const before = await tx.request.findUniqueOrThrow({
      where: { id },
      include: { status: true, requester: { select: { email: true } }, tasks: { select: { status: true } }, template: { select: { fieldConfig: true, requesterLayout: true } } },
    });
    if (before.isDeleted) throw new RequestError("This request is in the trash.");
    if (before.archivedAt && actor.type !== "system") throw new RequestError("This request is archived. Restore it to make changes.");

    const parsed = RequestFieldsSchema.partial().safeParse(patch);
    if (!parsed.success) throw new RequestError("Check the highlighted fields.", z.flattenError(parsed.error).fieldErrors);
    const { dates: typed, rest: parsedRest } = splitDates(parsed.data);
    const { customFields: customInput, ...rest } = parsedRest;
    const changes: Snapshot = Object.fromEntries(Object.entries(rest).filter(([, v]) => v !== undefined));
    // Phase 276: the fields the page posted, before the form rules fill any in (the check below counts
    // only these: a fill-in of a field the requester view does not show is not the requester's).
    const posted = new Set(Object.keys(changes));

    const next: Snapshot = { ...(before as unknown as Snapshot), ...changes };

    // Custom fields change only when the caller sends them (the edit form always does).
    // A full form submission also runs the form rules and the required-field checks.
    const allDefs = customInput || options.form ? await customFieldDefs(tx) : [];
    const beforeCustom = parseValues(before.customFields);
    let afterCustom = beforeCustom;
    const audience = options.audience ?? (actor.type === "system" ? "system" : "console");
    // Phase 490: on the portal's form, the fields its requester view gives it and the view's own mandatory ones.
    const view = audience === "portal" ? requesterLayoutOf(before.template?.requesterLayout) : null;
    const defs = view ? portalFormDefs(allDefs, placedCustomKeys(view)) : allDefs;
    const templateConfig = parseFieldConfig(before.template?.fieldConfig);
    let config = view ? requesterFieldConfig(templateConfig, view, storedByField(before, beforeCustom)) : templateConfig;
    let customRaw = customInput;
    // A field put back to its stored value (below) keeps its stored formatting too.
    const html: RequestHtml = { ...options.html };
    if (options.form) {
      const pre = { ...next };
      const form = await applyFormRules(tx, audience, before.kind, before.templateId, config, defs, next, customInput ?? {}, (k) => {
        delete changes[k];
        delete html[k as keyof RequestHtml];
        next[k] = (before as unknown as Snapshot)[k];
      });
      // Fill-ins count as changes (so the SLA is matched again when they touch its fields).
      for (const k of Object.keys(next)) if (next[k] !== pre[k] && next[k] !== (before as unknown as Snapshot)[k]) changes[k] = next[k];
      config = form.config;
      customRaw = form.custom;
      // The portal: a field the template hides (and no rule shows) keeps its value, whatever was posted.
      if (audience === "portal") {
        for (const k of options.portalFields ?? []) {
          if (config[k]?.hidden && (k in changes || k in html)) {
            delete changes[k];
            delete html[k as keyof RequestHtml];
            next[k] = (before as unknown as Snapshot)[k];
          }
        }
      }
      const missing = requiredErrors(audience, config, next, options.portalFields);
      const people = [...new Set([before.requesterId, ...(actor.id ? [actor.id] : [])])];
      if (view) await dropUnanswerable(tx, missing, next, before.kind, people);
      if (Object.keys(missing).length) throw new RequestError("Fill in the required fields.", missing);
      // Phase 490: only what this save changes is checked; a choice switched off since the request was raised may stay.
      const stored = before as unknown as Snapshot;
      if (audience === "portal" && options.portalFields) await checkPortalChoices(tx, new Set(Object.keys(changes).filter((k) => next[k] !== stored[k])), next, before.kind, people);
    }
    if (customRaw) {
      const custom = applyCustomValues(defs, customRaw, {
        audience,
        existing: beforeCustom,
        overrides: templateOverrides(config),
        category: audience === "system" ? undefined : { id: (next.categoryId as string | null) ?? null, changed: next.categoryId !== before.categoryId },
      });
      if (Object.keys(custom.errors).length) throw new RequestError("Fill in the required fields.", custom.errors);
      afterCustom = custom.values;
    }
    if ("categoryId" in changes || "subCategoryId" in changes || "itemId" in changes) await checkCategoryChain(tx, next);

    // Priority matrix when impact / urgency change.
    if ("impactId" in changes || "urgencyId" in changes) {
      const computed = await matrixPriority(tx, next.impactId as string, next.urgencyId as string);
      if (computed && (!settings.allowPriorityOverride || !("priorityId" in changes))) next.priorityId = computed;
    }

    // Phase 421: a new requester or site brings their customer.
    if ("requesterId" in changes || "siteId" in changes) {
      const who = await tx.user.findUnique({ where: { id: String(next.requesterId) }, select: { customerId: true } });
      next.customerId = await requestCustomerId(tx, who?.customerId, (next.siteId as string | null) ?? null);
      // Phase 423: and the service contract that was in force for them when the request was made.
      next.serviceContractId = await contractForRequest(tx, next.customerId as string | null, (next.siteId as string | null) ?? null, before.createdAt);
    }

    // Business rules on edit.
    const rules = await runRules(tx, "update", next.kind as "INCIDENT", (next.siteId as string) ?? null, criteriaSubject(next, before.requester.email, afterCustom), next, now);
    if (rules.abort && actor.type === "user") throw new RequestError(rules.abort.message);
    Object.assign(next, rules.set);
    ruleActions = rules.custom;

    // Auto-assign when the group changes and nobody is assigned.
    if (next.groupId !== before.groupId && !next.technicianId) {
      const auto = await pickTechnician(tx, assignSettings, "update", { kind: next.kind as "INCIDENT", groupId: (next.groupId as string) ?? null, technicianId: null }, criteriaSubject(next, before.requester.email, afterCustom), now);
      if (auto) next.technicianId = auto;
    }

    // Phase 258: a technician newly given the request while on leave (Delegation settings) does
    // not get it; it moves to unassigned (Phase 259: or to their backup) and the history says why.
    // Unassigning never checks, nor a hand-off already decided (one hop).
    const leave =
      next.technicianId && next.technicianId !== before.technicianId && !options.noLeaveMove
        ? await leaveMove(tx, String(next.technicianId), { createdAt: before.createdAt, dueAt: before.resolutionDueAt, at: now })
        : null;
    if (leave) next.technicianId = leave.toId;

    // Status transition rules.
    const newStatus = next.statusId !== before.statusId ? await tx.status.findUniqueOrThrow({ where: { id: String(next.statusId) } }) : before.status;
    // Life cycle: the status change a person asked for must be an allowed move. Changes made
    // by business rules or form rules, and by automation, are not held back.
    const askedStatus = patch.statusId ? String(patch.statusId) : null;
    if (actor.type !== "system" && !options.freeMove && askedStatus && askedStatus !== before.statusId) {
      const transitions = await transitionsForTemplate(tx, (next.templateId as string | null) ?? null);
      const check = checkMove(transitions, before.statusId, askedStatus, await moverOf(tx, actor.id), next);
      if (!check.ok) throw new RequestError(check.message, check.errors);
    }
    // A person changing the status may have to say why (Request settings).
    if (actor.type !== "system" && newStatus.id !== before.statusId) {
      const ask = settings.statusChangeReason === "ANY" || (settings.statusChangeReason === "ON_HOLD" && Boolean(newStatus.stopTimer) && newStatus.statusType !== "COMPLETED");
      if (ask && settings.statusReasonRequired && !options.reason?.trim()) throw new RequestError("Say why the status changes.", { reason: ["Say why the status changes."] });
    }
    const completing = newStatus.statusType === "COMPLETED" && before.status.statusType !== "COMPLETED";
    const reopening = newStatus.statusType !== "COMPLETED" && before.status.statusType === "COMPLETED";
    const timestamps: Prisma.RequestUpdateInput = {};
    // A person closing a resolved request is checked again: closing may need more (closure code,
    // comments). The auto-close job closes resolved requests as they are.
    const closingNow = newStatus.systemKey === "closed" && before.status.systemKey !== "closed";
    // Phase 450: no closing without the RCA report, by anyone or anything.
    if (closingNow && (await rcaMissing(tx, { id, kind: String(next.kind), mergedIntoId: before.mergedIntoId, approvalStatus: before.approvalStatus }))) {
      const asker = actor.id === before.requesterId ? await tx.user.findUnique({ where: { id: before.requesterId }, select: { userType: true } }) : null;
      if (asker?.userType === "REQUESTER") throw new RequestError(RCA_REQUESTER, { statusId: [RCA_REQUESTER] });
      throw new RequestError(`This request cannot be closed yet. ${RCA_NEEDED}`, { statusId: [RCA_NEEDED] });
    }
    if ((completing && (newStatus.systemKey === "resolved" || newStatus.systemKey === "closed")) || (closingNow && actor.type !== "system")) {
      const errors: Record<string, string[]> = {};
      if (closure.requireResolution && !String(next.resolution ?? "").trim()) errors.resolution = ["Add a resolution before resolving or closing."];
      if (closure.requireClosureCode && newStatus.systemKey === "closed" && !next.closureCodeId) errors.closureCodeId = ["Choose a closure code."];
      if (closure.requireCategory && !next.categoryId) errors.categoryId = ["Choose a category before closing."];
      if (closure.requireTasksClosed && before.tasks.some((t) => t.status !== "COMPLETED" && t.status !== "CANCELED")) {
        errors.statusId = ["Complete or cancel the open tasks first."];
      }
      // Closure rules: a parent completes after its child requests (for automation too, like tasks).
      if ((await getSetting("closureRules", tx)).request.childrenClosed) {
        const open = await tx.request.findMany({
          where: { parentLink: { is: { toId: id } }, isDeleted: false, status: { statusType: { not: "COMPLETED" } } },
          select: { number: true, kind: true },
          orderBy: { number: "asc" },
        });
        if (open.length) errors.statusId = [...(errors.statusId ?? []), `Close the linked child requests first: ${open.map((r) => formatRef(r, settings)).join(", ")}.`];
      }
      // The wider closure rules hold back people, not automation; requesters closing their own
      // request in the portal are not asked to confirm their own acknowledgement.
      if (actor.type !== "system") {
        const rules = (await getSetting("closureRules", tx)).request;
        const more = await requestCloseErrors(tx, id, next, afterCustom, newStatus.systemKey === "closed", rules);
        if (more) for (const [k, v] of Object.entries(more)) errors[k] = [...(errors[k] ?? []), ...v];
        if (rules.confirmAcknowledgement && actor.id !== before.requesterId && !options.acknowledged) {
          errors.acknowledged = ["Confirm that the requester accepted the fix."];
        }
      }
      if (Object.keys(errors).length) throw new RequestError(`This request cannot be completed yet. ${[...new Set(Object.values(errors).flat())].join(" ")}`, errors);
    }
    if (newStatus.id !== before.statusId) {
      if (newStatus.statusType === "COMPLETED") {
        if (newStatus.systemKey === "resolved" || !before.resolvedAt) timestamps.resolvedAt = now;
        if (newStatus.systemKey === "closed" || newStatus.systemKey === "canceled") timestamps.closedAt = now;
      }
      if (reopening) {
        timestamps.resolvedAt = null;
        timestamps.closedAt = null;
      }
    }

    // SLA: re-match when relevant fields changed, then pause / resume by status.
    const cal = await loadCalendar((next.siteId as string) ?? null, tx);
    let sla = before.slaId ? await tx.sla.findUnique({ where: { id: before.slaId } }) : null;
    let slaPatch: Prisma.RequestUncheckedUpdateInput = {};
    let state: SlaState = {
      responseDueAt: before.responseDueAt,
      resolutionDueAt: before.resolutionDueAt,
      firstRespondedAt: before.firstRespondedAt,
      slaPausedAt: before.slaPausedAt,
      slaRemainingMinutes: before.slaRemainingMinutes,
      slaResponseRemainingMinutes: before.slaResponseRemainingMinutes,
    };
    // Additional fields can decide which SLA applies too, so a change to them re-matches it.
    const customChanged = JSON.stringify(beforeCustom) !== JSON.stringify(afterCustom);
    // A service request's picked SLA stays unless the person picks another (Request settings).
    const srMode = next.kind === "SERVICE_REQUEST" ? settings.srSlaMode : "CONDITION";
    const pickChanged = srMode !== "CONDITION" && "slaId" in changes && (changes.slaId ?? null) !== (before.slaChosen ? before.slaId : null);
    // Phase 421: a new customer (from a new requester or site) can make a different SLA match.
    const customerChanged = (next.customerId ?? null) !== (before.customerId ?? null) || (next.serviceContractId ?? null) !== (before.serviceContractId ?? null);
    if (pickChanged || customChanged || customerChanged || SLA_FIELDS.some((k) => k in changes || k in rules.set)) {
      const pickId = srMode === "CONDITION" ? null : "slaId" in changes ? ((changes.slaId as string | null) ?? null) : before.slaChosen ? before.slaId : null;
      const picked = await pickableSla(tx, pickId, (next.siteId as string) ?? null);
      if (pickChanged && pickId && !picked) throw new RequestError("Check the highlighted fields.", { slaId: ["Choose an active service request SLA."] });
      const conditioned = srMode === "USER" ? null : await matchSla(tx, next.kind as "INCIDENT", (next.siteId as string) ?? null, criteriaSubject(next, before.requester.email, afterCustom), (next.serviceContractId as string | null) ?? null);
      const { sla: matched, chosen } = serviceSla(srMode, settings.srSlaConditionWins, picked, conditioned);
      if (chosen !== before.slaChosen) slaPatch = { slaChosen: chosen };
      if ((matched?.id ?? null) !== before.slaId) {
        sla = matched;
        const due = matched ? computeDueDates(before.createdAt, matched, cal) : { responseDueAt: null, resolutionDueAt: null };
        state = { ...state, ...due, slaPausedAt: null, slaRemainingMinutes: null, slaResponseRemainingMinutes: null };
        if (before.slaPausedAt) state = { ...state, ...pauseClock(state, now, matched, cal) };
        slaPatch = { ...slaPatch, slaId: matched?.id ?? null, resolutionEscalationLevel: 0, responseEscalated: false };
      }
    }
    if (newStatus.stopTimer && !state.slaPausedAt) state = { ...state, ...pauseClock(state, now, sla, cal) };
    if (!newStatus.stopTimer && state.slaPausedAt) state = { ...state, ...resumeClock(state, now, sla, cal) };
    // Due dates typed on the edit form win over the SLA's computed ones; a stopped clock keeps
    // the time left to the new date, so it resumes towards it.
    const typedDates = (["responseDueAt", "resolutionDueAt"] as const).filter((k) => typed[k] !== undefined);
    if (typedDates.length) {
      for (const k of typedDates) state = { ...state, [k]: typed[k] ?? null };
      if (state.slaPausedAt) state = { ...state, ...pauseClock({ ...state, slaPausedAt: null }, state.slaPausedAt, sla, cal) };
    }
    if (state.resolutionDueAt && before.resolutionDueAt?.getTime() !== state.resolutionDueAt.getTime() && state.resolutionDueAt > now) {
      slaPatch = { ...slaPatch, isOverdue: false, resolutionEscalationLevel: 0 };
    }
    if (state.responseDueAt && before.responseDueAt?.getTime() !== state.responseDueAt.getTime() && state.responseDueAt > now) {
      slaPatch = { ...slaPatch, isResponseOverdue: false, responseEscalated: false };
    }

    const data: Prisma.RequestUncheckedUpdateInput = {
      kind: next.kind as "INCIDENT",
      subject: next.subject as string,
      description: (next.description as string) ?? null,
      requesterId: next.requesterId as string,
      technicianId: (next.technicianId as string) ?? null,
      groupId: (next.groupId as string) ?? null,
      ...((next.groupId ?? null) !== before.groupId ? { groupSince: next.groupId ? now : null } : {}),
      // Leaving On Hold any other way ends the wait for the editor: nobody waits for them now.
      ...(before.editorWaitingSince && newStatus.id !== before.statusId ? { editorWaitingSince: null } : {}),
      // A completed request has nothing left to cancel: any cancel flag goes.
      ...(newStatus.statusType === "COMPLETED" ? { cancelRequestedAt: null, cancelRequestedById: null, cancelRequestReason: null } : {}),
      // Phase 399/400: and any open escalation ends with it (lib/requests/escalations.ts).
      ...(newStatus.statusType === "COMPLETED"
        ? { escalationRaisedAt: null, escalationRaisedById: null, escalationReason: null, escalationToIds: [], escalationToGroupId: null, escalationByTechnician: false }
        : {}),
      siteId: (next.siteId as string) ?? null,
      customerId: (next.customerId as string) ?? null,
      serviceContractId: (next.serviceContractId as string) ?? null,
      departmentId: (next.departmentId as string) ?? null,
      statusId: newStatus.id,
      priorityId: (next.priorityId as string) ?? null,
      impactId: (next.impactId as string) ?? null,
      impactDetails: (next.impactDetails as string) ?? null,
      urgencyId: (next.urgencyId as string) ?? null,
      levelId: (next.levelId as string) ?? null,
      modeId: (next.modeId as string) ?? null,
      requestTypeId: (next.requestTypeId as string) ?? null,
      categoryId: (next.categoryId as string) ?? null,
      subCategoryId: (next.subCategoryId as string) ?? null,
      itemId: (next.itemId as string) ?? null,
      emailsToNotify: (next.emailsToNotify as string[]) ?? [],
      resolution: (next.resolution as string) ?? null,
      ...htmlColumns(html, next),
      closureCodeId: (next.closureCodeId as string) ?? null,
      closureComments: (next.closureComments as string) ?? null,
      ...(typed.createdAt ? { createdAt: typed.createdAt } : {}),
      ...state,
      ...(slaPatch as Prisma.RequestUncheckedUpdateInput),
      ...(timestamps as Prisma.RequestUncheckedUpdateInput),
      lastActivityAt: now,
      // The assigned technician's own changes do not make the request unread for them.
      ...(actor.id && actor.id === ((next.technicianId as string | null) ?? null) ? { technicianSeenAt: now } : {}),
    };

    const fieldChanges = [
      ...(await diffRequest(tx, before as unknown as Record<string, unknown>, data as Record<string, unknown>)),
      ...diffCustomValues(defs, beforeCustom, afterCustom),
    ];
    // Phase 273: the fields this save changes because they were sent (not the SLA's dates or a
    // business rule's settings) that someone changed after the edit page was drawn. Phase 276: only
    // the fields the page posted (not the form rules' fill-ins); on the portal, only the additional
    // fields it posted (the console's edit form posts them all).
    // Answers edited on the portal: each changed one is a history entry of its own. Phase 328: they
    // are worked out before the check, which counts them all (the form posts every answer), so a
    // page opened before a technician changed an answer in the resources does not put it back.
    if (options.answers) {
      const was = new Map((Array.isArray(before.answers) ? (before.answers as Answer[]) : []).map((a) => [a.id, a]));
      for (const a of options.answers) if (was.get(a.id)?.value !== a.value) fieldChanges.push({ field: answerField(a.id), label: a.label, from: was.get(a.id)?.value ?? null, to: a.value });
      for (const [aid, a] of was) if (!options.answers.some((x) => x.id === aid)) fieldChanges.push({ field: answerField(aid), label: a.label, from: a.value, to: null });
      if (fieldChanges.some((c) => isAnswerField(c.field))) data.answers = options.answers as unknown as Prisma.InputJsonValue;
    }
    if (options.unseenSince) {
      const sent = new Set([...posted, ...Object.entries(typed).filter(([, v]) => v !== undefined).map(([k]) => k)]);
      const customSent = (field: string) =>
        customInput !== undefined && field.startsWith(CUSTOM_PREFIX) && (audience !== "portal" || field.slice(CUSTOM_PREFIX.length) in customInput);
      const own = fieldChanges.filter((c) => sent.has(c.field) || customSent(c.field) || (options.answers !== undefined && isAnswerField(c.field)));
      // Phase 336: on the portal, people and statuses are named as the portal's History names them.
      const voice =
        audience === "portal" && actor.id
          ? { viewerId: actor.id, statusName: requesterStatusName(await tx.status.findMany({ select: { name: true, systemKey: true, statusType: true, stopTimer: true } })) }
          : undefined;
      const lines = await collidingLines(tx, "Request", id, options.unseenSince, own, options.zone, voice);
      if (lines) throw new RequestError(collisionMessage("request"), { overwrite: lines });
    }
    // New files on the portal's edit form.
    if (options.files?.length) {
      fieldChanges.push({ field: "attachments", label: "Attachments", from: null, to: options.files.map((f) => f.fileName).join(", ") });
      data.attachments = { create: options.files.map((f) => ({ ...f, uploadedById: actor.id })) };
    }
    if (fieldChanges.length === 0) {
      // Only the formatting changed (the words did not): it is saved, with no history entry.
      const formatting = htmlColumns(html, next);
      const reformatted = Object.entries(formatting).some(([k, v]) => (before as unknown as Record<string, unknown>)[k] !== v);
      if (reformatted) await tx.request.update({ where: { id }, data: formatting });
      // Phase 258: an unassigned request given to someone on leave stays unassigned; the history says why.
      if (leave) await recordHistory(tx, id, SYSTEM_ACTOR, "request.delegated", movedHistory(leave));
      // Phase 269: a person's comment with nothing else changed is kept (the portal's history leaves such entries out).
      if (options.keepComment && actor.type !== "system" && options.reason?.trim()) await recordHistory(tx, id, actor, "request.updated", { changes: [], reason: options.reason.trim() } as never);
      return loadNotifiable(tx, id);
    }
    if (customInput) data.customFields = afterCustom;
    Object.assign(
      data,
      nextCounters(
        before,
        { status: before.status, technicianId: before.technicianId, groupId: before.groupId },
        { status: newStatus, technicianId: (next.technicianId as string | null) ?? null, groupId: (next.groupId as string | null) ?? null },
        now,
      ),
    );
    // The closing person's own First Call Resolution answer stands over the worked-out one.
    if (options.firstCallResolved !== undefined && newStatus.statusType === "COMPLETED" && before.status.statusType !== "COMPLETED") data.firstCallResolved = options.firstCallResolved;
    await tx.request.update({ where: { id }, data });
    // The wait for the editor ended some other way: the template's approvals start now, as
    // they would after the editor's update (never on a completed request).
    if (before.editorWaitingSince && newStatus.id !== before.statusId && newStatus.statusType !== "COMPLETED") await startTemplateApprovals(tx, id);
    await recordHistory(tx, id, actor, "request.updated", {
      changes: fieldChanges,
      ...(options.reason ? { reason: options.reason } : {}),
      ...(rules.applied.length ? { rulesApplied: rules.applied } : {}),
    } as never);
    if (leave) await recordHistory(tx, id, SYSTEM_ACTOR, "request.delegated", movedHistory(leave));
    // Phase 399: an open escalation ended with the request (cleared above); a technician's (Phase 400)
    // is recorded apart, as the portal lists the requester's own only (escalationHandledAction).
    if (before.escalationRaisedAt && newStatus.statusType === "COMPLETED") {
      const action = before.escalationByTechnician ? "request.technician_escalation_handled" : "request.escalation_handled";
      await recordHistory(tx, id, actor, action, { note: `The request was ${newStatus.name.toLowerCase()}.` });
    }

    const full = await loadNotifiable(tx, id);
    const extra = { "actor.name": actor.name };
    if (full.technicianId && full.technicianId !== before.technicianId && full.technicianId !== actor.id && !options.quietAssign) {
      await notifyRequest(tx, "request.assigned.technician", full, [full.technician?.email], settings, extra);
    }
    // Phase 439: one mail to the requester per change: the status mail names the technician, so
    // "assigned" and "updated" go only to someone who has not just heard.
    const statusTold = newStatus.id !== before.statusId ? await tellStatus(tx, before.status, newStatus, full, settings, extra, { actor, quiet: options.quietStatus }) : [];
    const untoldRequester = () => (statusTold.includes(full.requester.email.toLowerCase()) ? [] : [full.requester.email]);
    if (full.technicianId && full.technicianId !== before.technicianId && !options.quietAssign) {
      statusTold.push(...(await notifyRequest(tx, "request.assigned.requester", full, untoldRequester(), settings, extra)));
    }
    // Updates by technicians: the requester, the followers and the group may hear about them.
    if (actor.type === "user" && actor.id !== before.requesterId && fieldChanges.length) {
      if (newStatus.id === before.statusId) await notifyRequest(tx, "request.updated.requester", full, untoldRequester(), settings, extra);
      await notifyRequest(tx, "request.updated.followers", full, await followerAddresses(tx, id, actor.id), settings, extra);
      if (full.groupId) await notifyRequest(tx, "request.updated.group", full, (await groupNoticeAddresses(tx, full.groupId, "updated")).filter((e) => e !== actorEmail(full, actor)), settings, extra);
    }
    if (newStatus.id !== before.statusId && (newStatus.systemKey === "resolved" || newStatus.systemKey === "closed") && full.emailsToNotify.length) {
      await notifyRequest(tx, newStatus.systemKey === "resolved" ? "request.resolved.cc" : "request.closed.cc", full, full.emailsToNotify, settings, extra);
    }
    if (newStatus.id !== before.statusId && (newStatus.systemKey === "resolved" || newStatus.systemKey === "closed")) await maybeSendSurvey(tx, id, settings, newStatus.systemKey);
    if (newStatus.id !== before.statusId && newStatus.systemKey === "closed") {
      await notifyRequest(tx, "request.closed.picked", full, await pickedTechnicianEmails(tx, "request.closed.picked", actor.id), settings, extra);
    }
    if (newStatus.id !== before.statusId && newStatus.systemKey === "canceled") {
      await notifyRequest(tx, "request.canceled.picked", full, await pickedTechnicianEmails(tx, "request.canceled.picked", actor.id), settings, extra);
    }
    if (newStatus.id !== before.statusId && before.status.systemKey === "canceled" && newStatus.statusType !== "COMPLETED") {
      // The request's technician hears by default, as well as the technicians picked on the rule.
      const ownTech = full.technicianId && full.technicianId !== actor.id ? full.technician?.email : null;
      await notifyRequest(tx, "request.reopened_from_cancel.technicians", full, [ownTech, ...(await pickedTechnicianEmails(tx, "request.reopened_from_cancel.technicians", actor.id))], settings, extra);
    }
    // A new SLA on an update: the requester learns the new target date (they do not know SLA names well).
    if ("slaId" in slaPatch && (slaPatch.slaId ?? null) !== before.slaId && actor.id !== before.requesterId) {
      const slaName = slaPatch.slaId ? ((await tx.sla.findUnique({ where: { id: String(slaPatch.slaId) }, select: { name: true } }))?.name ?? "a new SLA") : "no SLA";
      await notifyRequest(tx, "request.sla.changed.requester", full, [full.requester.email], settings, { ...extra, "sla.name": slaName });
    }
    if (audience === "portal" && actor.id === before.requesterId && ("subject" in changes || "description" in changes) && full.technician) {
      await notifyRequest(tx, "request.edited_by_requester.technician", full, [full.technician.email], settings, { "actor.name": actor.name });
    }
    await sendRuleNotifications(tx, rules, full, settings);
    return full;
  };
  // Inside a caller's transaction the change is not committed yet, so triggers only run
  // for edits that own their transaction (forms, the portal, email, bulk actions).
  if (options.tx) return run(options.tx);
  const updated = await db.$transaction(run);
  if (!options.noTriggers) {
    await runRuleActions(ruleActions, id, actor);
    await runTriggers("update", id, actor);
  }
  return updated;
}

// ---------------------------------------------------------------------------
// Conversations
// ---------------------------------------------------------------------------

export type CommentInput = {
  kind: "REPLY" | "NOTE" | "REQUESTER_MESSAGE";
  body: string;
  /** The editor's formatting of `body` (Phase 169): sanitized HTML whose text is `body`. */
  bodyHtml?: string | null;
  isPublic?: boolean;
  cc?: string[];
  authorEmail?: string;
  emailMessageId?: string;
  /** Notes only: the people picked with @ in the note box (checked, see ./mentions). */
  mentionIds?: string[];
  /** It came by email (the email intake says so): first response and reopening follow the email settings. */
  byEmail?: boolean;
  /** Notes: email the assigned technician (default yes; the note box can untick it). */
  emailTechnician?: boolean;
  /** What the reply does to the request, when the caller already decided (the email intake). */
  outcome?: ReplyOutcome;
};

/**
 * Adds a reply, note or requester message. Replies email the requester; requester messages
 * reopen or resume the request according to settings and notify the technician.
 * Phase 420: `pictures` are the pictures pasted into the text (already stored): they become files
 * of the comment, the text shows them in place, and the mails that carry the text carry them.
 */
export async function addComment(requestId: string, input: CommentInput, actor: Actor, files: StoredFile[] = [], pictures: PostedPicture[] = []) {
  const written = input.body.trim();
  // The formatting is kept only when its text is the message's; a picture only when it came with the
  // form: one that points anywhere else is taken out, of the text too.
  const { body, bodyHtml } = withPictures(written, htmlFor(written, input.bodyHtml, { pictures: true }), madePictures(pictures));
  const stored = [...files, ...pictures.map((p) => p.file)];
  if (!body && files.length === 0) {
    if (stored.length) await removeFiles(stored);
    throw new RequestError("Write a message.", { body: ["Write a message."] });
  }
  try {
    return await db.$transaction(async (tx) => {
      const now = new Date();
      const settings = await getSetting("requests", tx);
      const request = await tx.request.findUniqueOrThrow({ where: { id: requestId }, include: { status: true } });
      if (request.isDeleted) throw new RequestError("This request is in the trash.");
      // A requester writing back brings an archived request back; staff restore it first.
      if (request.archivedAt) {
        if (input.kind !== "REQUESTER_MESSAGE") throw new RequestError("This request is archived. Restore it to make changes.");
        await tx.request.update({ where: { id: requestId }, data: { archivedAt: null } });
        await recordHistory(tx, requestId, actor, "request.unarchived", { reason: "Requester wrote back" });
      }

      const isPublic = input.kind === "NOTE" ? Boolean(input.isPublic) : true;
      const mentioned = input.kind === "NOTE" && input.mentionIds?.length ? await resolveMentions(tx, requestId, body, input.mentionIds, actor.id) : [];
      const comment = await tx.requestComment.create({
        data: {
          requestId,
          kind: input.kind,
          isPublic,
          authorId: actor.id,
          authorEmail: input.authorEmail ?? null,
          body,
          bodyHtml,
          ccAddresses: input.cc ?? [],
          emailMessageId: input.emailMessageId ?? null,
          mentionIds: mentioned.map((m) => m.id),
          attachments: stored.length ? { create: [...files, ...pictureRows(pictures)].map((f) => ({ ...f, requestId, uploadedById: actor.id })) } : undefined,
        },
      });

      const isTechResponse = input.kind === "REPLY" || (input.kind === "NOTE" && isPublic && (input.byEmail ? settings.firstResponseOnEmailReply : settings.firstResponseOnPublicNote));
      await tx.request.update({
        where: { id: requestId },
        data: {
          lastActivityAt: now,
          // The assigned technician's own replies and notes do not make the request unread for them.
          ...(actor.id && actor.id === request.technicianId ? { technicianSeenAt: now } : {}),
          // "Awaiting update": the requester wrote and no technician has replied since.
          ...(input.kind === "REQUESTER_MESSAGE" && !request.awaitingSince ? { awaitingSince: now } : {}),
          ...(input.kind === "REPLY" ? { awaitingSince: null } : {}),
          ...(isTechResponse && !request.firstRespondedAt && actor.id !== request.requesterId ? { firstRespondedAt: now, isResponseOverdue: false } : {}),
        },
      });
      await recordHistory(tx, requestId, actor, `comment.${input.kind.toLowerCase()}`, { commentId: comment.id, isPublic });

      // Requester messages (and, when allowed, technicians' email replies) can move the request
      // back into play: see ./reopen. A request waiting for its editor stays On Hold.
      let reopened = false;
      const byTechnicianEmail = input.kind === "NOTE" && Boolean(input.byEmail);
      const outcome: ReplyOutcome | null =
        input.outcome ??
        (input.kind === "REQUESTER_MESSAGE" || byTechnicianEmail
          ? replyOutcome(request, settings, { by: input.kind === "REQUESTER_MESSAGE" ? "REQUESTER" : "TECHNICIAN", byEmail: Boolean(input.byEmail) }, now)
          : null);
      if (outcome?.action === "MOVE") {
        const target = await statusByKey(tx, outcome.statusKey);
        if (target.id !== request.statusId) {
          await updateRequest(requestId, { statusId: target.id }, SYSTEM_ACTOR, { tx, reason: byTechnicianEmail ? "Technician replied by email" : "Requester replied" });
          reopened = outcome.reopen;
        }
      }

      const full = await loadNotifiable(tx, requestId);
      const extra = { "actor.name": actor.name, "comment.body": input.kind === "NOTE" ? plainMentions(body) : body };
      // Mails carry the message's formatting where the template gives it a paragraph of its own.
      const htmlValues = { "comment.body": bodyHtml && input.kind === "NOTE" ? plainMentions(bodyHtml) : bodyHtml };
      // Phase 420: the text's pictures go with every mail that shows the text.
      const inMail = mailPictures(bodyHtml, pictures);
      const withBody = { htmlValues, ...(inMail.length ? { attachments: inMail } : {}) };
      // The people mentioned hear by their own mail, and not again by the note mails below.
      const told = new Set(await notifyRequest(tx, "request.mention.user", full, mentioned.map((m) => m.email), settings, extra, withBody));
      const untold = (to: string[]) => to.filter((e) => !told.has(e.toLowerCase()));
      if (input.kind === "REPLY") {
        // The files sent with the reply go with the requester's mail (and its copies).
        await notifyRequest(tx, "request.reply.requester", full, [full.requester.email], settings, extra, {
          cc: [...new Set([...(input.cc ?? []), ...full.emailsToNotify])],
          attachments: [...inMail, ...files],
          htmlValues,
        });
      } else if (input.kind === "REQUESTER_MESSAGE") {
        // A reply kept quietly on a request in one of the "remaining" completed statuses tells nobody.
        const quiet = outcome?.action === "KEEP" && !outcome.notify;
        const to = quiet ? [] : full.technician ? [full.technician.email] : full.groupId ? await groupAddresses(tx, full.groupId) : [];
        await notifyRequest(tx, reopened ? "request.reopened_by_requester.technician" : "request.requester_message.technician", full, to, settings, extra, withBody);
      } else if (full.technician && full.technicianId !== actor.id && input.emailTechnician !== false) {
        await notifyRequest(tx, "request.note.technician", full, untold([full.technician.email]), settings, extra, withBody);
      }
      if (input.kind === "NOTE" && isPublic) await notifyRequest(tx, "request.note.requester", full, [full.requester.email], settings, extra, withBody);
      const followersEvent = input.kind === "REPLY" ? "request.reply.followers" : input.kind === "REQUESTER_MESSAGE" ? "request.requester_message.followers" : "request.note.followers";
      await notifyRequest(tx, followersEvent, full, untold(await followerAddresses(tx, requestId, actor.id)), settings, extra, withBody);
      return comment;
    });
  } catch (err) {
    if (stored.length) await removeFiles(stored);
    throw err;
  }
}

export function refFor(request: { kind: "INCIDENT" | "SERVICE_REQUEST"; number: number }, settings: SettingValue<"requests">) {
  return formatRef(request, settings);
}

type MailStatus = { systemKey: string | null; statusType: string; stopTimer: boolean };

/**
 * Phase 439: the rule that tells the requester of a move to `next`. A rule that is switched off tells
 * nothing, and the general "Status changed" is only for statuses with no rule of their own.
 */
export function statusRule(from: MailStatus, next: MailStatus): string {
  if (next.systemKey === "resolved") return "request.resolved.requester";
  if (next.systemKey === "closed") return "request.closed.requester";
  if (next.systemKey === "canceled") return "request.cancelled.requester";
  if (from.statusType === "COMPLETED" && next.statusType !== "COMPLETED") return from.systemKey === "canceled" ? "request.reopened_from_cancel.requester" : "request.reopened.requester";
  if (next.statusType !== "COMPLETED" && (next.systemKey === "on_hold" || next.stopTimer)) return "request.on_hold.requester";
  if (next.systemKey === "in_progress") return "request.in_progress.requester";
  return "request.status.requester";
}

/** Tells the requester of a new status; the addresses told. */
async function tellStatus(tx: Tx, from: MailStatus, next: MailStatus, full: NotifiableRequest, settings: SettingValue<"requests">, extra: Record<string, string>, by: { actor: Actor; quiet?: boolean }) {
  const event = statusRule(from, next);
  // Quiet: another mail tells of the same thing (an approval, an editor). An end is always told.
  if (by.quiet && next.statusType !== "COMPLETED") return [];
  // Someone who takes their own cancelling back knows.
  if (event === "request.reopened_from_cancel.requester" && by.actor.id === full.requesterId) return [];
  return notifyRequest(tx, event, full, [full.requester.email], settings, extra);
}

/** Email addresses of a request's followers, leaving out the person who acted. */
async function followerAddresses(tx: Tx, requestId: string, actorId: string | null) {
  const rows = await tx.requestFollower.findMany({ where: { requestId, ...(actorId ? { userId: { not: actorId } } : {}) }, select: { user: { select: { email: true, isActive: true } } } });
  return rows.filter((r) => r.user.isActive).map((r) => r.user.email);
}

/** The acting person's address when it is the technician's (so the group mail skips them). */
function actorEmail(full: { technicianId: string | null; technician: { email: string } | null }, actor: Actor) {
  return actor.id && full.technicianId === actor.id ? full.technician?.email : undefined;
}
