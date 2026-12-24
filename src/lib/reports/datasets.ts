// Report datasets. Every column, group, measure and filter a report can use is defined here;
// saved reports only name these keys. Each dataset is scoped with its own module's scoping
// function for the person running the report, so reports never show more than the module would.
import { assetWhereFor } from "@/lib/assets/scope";
import type { CurrentUser } from "@/lib/auth/session";
import { changeWhereFor } from "@/lib/changes/scope";
import { contractWhereFor } from "@/lib/contracts/service";
import { serviceContractWhereFor } from "@/lib/service-contracts/service";
import {
  DAY_MS,
  KIND_SHORT,
  RENEWAL_METHOD,
  SERVICE_BILLING,
  SERVICE_CONTRACT_STATE_LABEL,
  SUPPORT_HOURS,
  VISIT_STATE_LABEL,
  daysBeforeEnd,
  serviceContractRef,
  serviceContractState,
  visitState,
  withTax,
} from "@/lib/service-contracts/terms";
import { CHANGE_STAGE_LABEL } from "@/lib/changes/stages";
import { totalCost } from "@/lib/costs";
import { db } from "@/lib/db";
import { scopeFor } from "@/lib/permissions";
import { sharedWithWhere } from "@/lib/solutions/service";
import { PROBLEM_STATUS_LABEL } from "@/lib/problems/labels";
import { problemWhereFor } from "@/lib/problems/scope";
import { PURCHASE_STATUS_LABEL, purchaseWhereFor } from "@/lib/purchases/service";
import { projectWhereFor } from "@/lib/projects/service";
import { orderTotals, type LineAmounts, type OrderAmounts } from "@/lib/purchases/totals";
import { releaseWhereFor } from "@/lib/releases/scope";
import { RELEASE_STAGE_LABEL } from "@/lib/releases/stages";
import { formatCustomValue, parseOptions, parseValues } from "@/lib/requests/custom-fields";
import { formatRef } from "@/lib/requests/ref";
import { requestWhereFor } from "@/lib/requests/scope";
import type { SettingValue } from "@/lib/settings";

export type Row = Record<string, unknown>;
export type Opt = { value: string; label: string };
export type RunContext = { requests: SettingValue<"requests">; itsm: SettingValue<"itsm">; solutionPrefix: string; zone: string };
type Cell = string | number | Date | null;

/** Minimal surface of a Prisma delegate used by the engine. */
export type Delegate = {
  count(args: object): Promise<number>;
  groupBy(args: object): Promise<Row[]>;
  findMany(args: object): Promise<Row[]>;
};

export type GroupDef = {
  key: string;
  label: string;
  /** A scalar column: counts use groupBy and are exact. */
  column?: string;
  /** Otherwise a value read from each row (needs a relation). */
  select?: object;
  read?: (row: Row) => string | null;
  /** Display names for group keys. */
  labels?: (keys: string[]) => Promise<Map<string, string>> | Map<string, string>;
  empty?: string;
  /** The column holds true/false: drill-down keys are read back as booleans. */
  boolean?: boolean;
};
export type MeasureDef = { key: string; label: string; select: object; read: (row: Row) => number | null; agg: "avg" | "sum"; format: (n: number) => string };
/** `long`: a long-text column, given the wider "large text" width in report tables. */
export type ColumnDef = { key: string; label: string; long?: boolean; select: object; read: (row: Row, ctx: RunContext) => Cell };
export type FilterDef = { key: string; label: string; options: Opt[] | (() => Promise<Opt[]>); where: (values: string[]) => object };

export type Dataset = {
  key: string;
  label: string;
  description: string;
  /** Permission module that must allow "view". */
  module: string;
  delegate: () => Delegate;
  scope: (user: CurrentUser) => object | null;
  dates: { key: string; label: string }[];
  groups: GroupDef[];
  measures: MeasureDef[];
  columns: ColumnDef[];
  defaultColumns: string[];
  filters: FilterDef[];
  hrefSelect: object;
  href: (row: Row) => string;
};

// Helpers -------------------------------------------------------------------------------

type NamedModel = { findMany(args: object): Promise<{ id: string; name: string }[]> };
const model = (name: string) => (db as unknown as Record<string, NamedModel>)[name];

/** id -> name for a lookup table. */
const names = (table: string) => async (keys: string[]) => {
  const ids = keys.filter((k) => k !== "");
  const rows = ids.length ? await model(table).findMany({ where: { id: { in: ids } }, select: { id: true, name: true } }) : [];
  return new Map(rows.map((r) => [r.id, r.name]));
};
const fixed = (labels: Record<string, string>) => () => new Map(Object.entries(labels));
const options = (table: string, where: object = {}) => async () =>
  (await model(table).findMany({ where, select: { id: true, name: true }, orderBy: { name: "asc" } })).map((r) => ({ value: r.id, label: r.name }));
const inIds = (field: string) => (values: string[]) => ({ [field]: { in: values } });
const hours = (from: unknown, to: unknown) => (from instanceof Date && to instanceof Date ? (to.getTime() - from.getTime()) / 3_600_000 : null);
const fmtHours = (n: number) => `${n.toFixed(1)} h`;
const fmtCount = (n: number) => String(Math.round(n));
const fmtMoney = (n: number) => n.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const name = (v: unknown) => (v && typeof v === "object" && "name" in v ? String((v as { name: unknown }).name) : null);
const get = (row: Row, path: string) => path.split(".").reduce<unknown>((o, k) => (o && typeof o === "object" ? (o as Row)[k] : null), row);
const yesNo = { true: "Yes", false: "No" };

// Requests ------------------------------------------------------------------------------

const requests: Dataset = {
  key: "requests",
  label: "Requests",
  description: "Incidents and service requests.",
  module: "requests",
  delegate: () => db.request as unknown as Delegate,
  scope: (u) => requestWhereFor(u, "view"),
  dates: [
    { key: "createdAt", label: "Created" },
    { key: "resolvedAt", label: "Resolved" },
    { key: "closedAt", label: "Closed" },
  ],
  groups: [
    { key: "status", label: "Status", column: "statusId", labels: names("status") },
    { key: "priority", label: "Priority", column: "priorityId", labels: names("priority"), empty: "No priority" },
    { key: "technician", label: "Technician", column: "technicianId", labels: names("user"), empty: "Unassigned" },
    { key: "group", label: "Group", column: "groupId", labels: names("technicianGroup"), empty: "No group" },
    { key: "category", label: "Category", column: "categoryId", labels: names("category"), empty: "No category" },
    { key: "site", label: "Site", column: "siteId", labels: names("site"), empty: "No site" },
    // Phase 424: whose request it is, and the service contract it falls under.
    { key: "customer", label: "Customer", column: "customerId", labels: names("customer"), empty: "No customer" },
    { key: "serviceContract", label: "Service contract", column: "serviceContractId", labels: names("serviceContract"), empty: "No service contract" },
    { key: "mode", label: "Mode", column: "modeId", labels: names("mode"), empty: "No mode" },
    { key: "requestType", label: "Request type", column: "requestTypeId", labels: names("requestType"), empty: "No type" },
    { key: "kind", label: "Kind", column: "kind", labels: fixed({ INCIDENT: "Incident", SERVICE_REQUEST: "Service request" }) },
    { key: "overdue", label: "SLA", column: "isOverdue", boolean: true, labels: fixed({ true: "SLA violated", false: "Within SLA" }) },
    { key: "responseOverdue", label: "First response", column: "isResponseOverdue", boolean: true, labels: fixed({ true: "First response violated", false: "First response in time" }) },
    { key: "fcr", label: "First-call resolution", column: "firstCallResolved", boolean: true, labels: fixed({ true: "Resolved first time", false: "Not first-call" }) },
    { key: "department", label: "Department", column: "departmentId", labels: names("department"), empty: "No department" },
    { key: "level", label: "Level", column: "levelId", labels: names("level"), empty: "No level" },
    {
      key: "state",
      label: "Open or completed",
      select: { status: { select: { statusType: true } } },
      read: (r) => String(get(r, "status.statusType")),
      labels: fixed({ IN_PROGRESS: "Open", COMPLETED: "Completed" }),
    },
  ],
  measures: [
    {
      key: "resolutionHours",
      label: "Average resolution time (clock hours, created to resolved)",
      select: { createdAt: true, resolvedAt: true },
      read: (r) => hours(r.createdAt, r.resolvedAt),
      agg: "avg",
      format: fmtHours,
    },
    {
      key: "firstResponseHours",
      label: "Average first response (clock hours)",
      select: { createdAt: true, firstRespondedAt: true },
      read: (r) => hours(r.createdAt, r.firstRespondedAt),
      agg: "avg",
      format: fmtHours,
    },
    { key: "reopenCount", label: "Times reopened", select: { reopenCount: true }, read: (r) => r.reopenCount as number, agg: "sum", format: fmtCount },
    { key: "onHoldCount", label: "Times put on hold", select: { onHoldCount: true }, read: (r) => r.onHoldCount as number, agg: "sum", format: fmtCount },
    { key: "onHoldHours", label: "Hours on hold", select: { onHoldMinutes: true }, read: (r) => (r.onHoldMinutes as number) / 60, agg: "sum", format: fmtHours },
    { key: "technicianReassignCount", label: "Technician reassignments", select: { technicianReassignCount: true }, read: (r) => r.technicianReassignCount as number, agg: "sum", format: fmtCount },
    { key: "groupReassignCount", label: "Group reassignments", select: { groupReassignCount: true }, read: (r) => r.groupReassignCount as number, agg: "sum", format: fmtCount },
    { key: "updateCount", label: "Updates", select: { updateCount: true }, read: (r) => r.updateCount as number, agg: "sum", format: fmtCount },
  ],
  columns: [
    { key: "ref", label: "Request", select: { number: true, kind: true }, read: (r, c) => formatRef(r as { number: number; kind: "INCIDENT" | "SERVICE_REQUEST" }, c.requests) },
    { key: "subject", label: "Subject", long: true, select: { subject: true }, read: (r) => r.subject as string },
    { key: "requester", label: "Requester", select: { requester: { select: { name: true } } }, read: (r) => name(r.requester) },
    { key: "technician", label: "Technician", select: { technician: { select: { name: true } } }, read: (r) => name(r.technician) },
    { key: "group", label: "Group", select: { group: { select: { name: true } } }, read: (r) => name(r.group) },
    { key: "status", label: "Status", select: { status: { select: { name: true } } }, read: (r) => name(r.status) },
    { key: "priority", label: "Priority", select: { priority: { select: { name: true } } }, read: (r) => name(r.priority) },
    { key: "category", label: "Category", select: { category: { select: { name: true } } }, read: (r) => name(r.category) },
    { key: "customer", label: "Customer", select: { customer: { select: { name: true } } }, read: (r) => name(r.customer) },
    { key: "site", label: "Site", select: { site: { select: { name: true } } }, read: (r) => name(r.site) },
    { key: "serviceContract", label: "Service contract", select: { serviceContract: { select: { name: true } } }, read: (r) => name(r.serviceContract) },
    { key: "createdAt", label: "Created", select: { createdAt: true }, read: (r) => r.createdAt as Date },
    { key: "resolvedAt", label: "Resolved", select: { resolvedAt: true }, read: (r) => r.resolvedAt as Date | null },
    { key: "dueAt", label: "Due by", select: { resolutionDueAt: true }, read: (r) => r.resolutionDueAt as Date | null },
    { key: "overdue", label: "SLA violated", select: { isOverdue: true }, read: (r) => (r.isOverdue ? "Yes" : "No") },
    { key: "reopenCount", label: "Reopened", select: { reopenCount: true }, read: (r) => r.reopenCount as number },
    { key: "onHoldHours", label: "Hours on hold", select: { onHoldMinutes: true }, read: (r) => Math.round(((r.onHoldMinutes as number) / 60) * 10) / 10 },
    { key: "reassignCount", label: "Reassigned", select: { technicianReassignCount: true }, read: (r) => r.technicianReassignCount as number },
    { key: "fcr", label: "First-call resolution", select: { firstCallResolved: true }, read: (r) => (r.firstCallResolved ? "Yes" : "No") },
    { key: "archived", label: "Archived", select: { archivedAt: true }, read: (r) => r.archivedAt as Date | null },
  ],
  defaultColumns: ["ref", "subject", "requester", "technician", "status", "priority", "createdAt"],
  filters: [
    { key: "status", label: "Status", options: options("status", { isActive: true }), where: inIds("statusId") },
    { key: "priority", label: "Priority", options: options("priority", { isActive: true }), where: inIds("priorityId") },
    { key: "group", label: "Group", options: options("technicianGroup"), where: inIds("groupId") },
    { key: "customer", label: "Customer", options: options("customer"), where: inIds("customerId") },
    { key: "site", label: "Site", options: options("site"), where: inIds("siteId") },
    { key: "serviceContract", label: "Service contract", options: options("serviceContract"), where: inIds("serviceContractId") },
    { key: "kind", label: "Kind", options: [{ value: "INCIDENT", label: "Incident" }, { value: "SERVICE_REQUEST", label: "Service request" }], where: (v) => ({ kind: { in: v } }) },
    { key: "overdue", label: "SLA", options: [{ value: "true", label: "SLA violated" }, { value: "false", label: "Within SLA" }], where: (v) => (v.length === 1 ? { isOverdue: v[0] === "true" } : {}) },
    { key: "state", label: "Open or completed", options: [{ value: "IN_PROGRESS", label: "Open" }, { value: "COMPLETED", label: "Completed" }], where: (v) => ({ status: { statusType: { in: v } } }) },
    { key: "responseOverdue", label: "First response", options: [{ value: "true", label: "Violated" }, { value: "false", label: "In time" }], where: (v) => (v.length === 1 ? { isResponseOverdue: v[0] === "true" } : {}) },
    { key: "fcr", label: "First-call resolution", options: [{ value: "true", label: "Yes" }, { value: "false", label: "No" }], where: (v) => (v.length === 1 ? { firstCallResolved: v[0] === "true" } : {}) },
    { key: "reopened", label: "Reopened", options: [{ value: "true", label: "Reopened at least once" }], where: (v) => (v.includes("true") ? { reopenCount: { gt: 0 } } : {}) },
    { key: "archived", label: "Archived", options: [{ value: "true", label: "Archived" }, { value: "false", label: "Not archived" }], where: (v) => (v.length === 1 ? { archivedAt: v[0] === "true" ? { not: null } : null } : {}) },
  ],
  hrefSelect: { number: true },
  href: (r) => `/requests/${r.number}`,
};

// Problems --------------------------------------------------------------------------------

const problems: Dataset = {
  key: "problems",
  label: "Problems",
  description: "Root causes, known errors and their resolution.",
  module: "problems",
  delegate: () => db.problem as unknown as Delegate,
  scope: (u) => problemWhereFor(u, "view"),
  dates: [
    { key: "createdAt", label: "Created" },
    { key: "resolvedAt", label: "Resolved" },
    { key: "closedAt", label: "Closed" },
  ],
  groups: [
    { key: "status", label: "Status", column: "status", labels: () => new Map(Object.entries(PROBLEM_STATUS_LABEL).map(([k, v]) => [k, v.label])) },
    { key: "priority", label: "Priority", column: "priorityId", labels: names("priority"), empty: "No priority" },
    { key: "technician", label: "Technician", column: "technicianId", labels: names("user"), empty: "Unassigned" },
    { key: "group", label: "Group", column: "groupId", labels: names("technicianGroup"), empty: "No group" },
    { key: "category", label: "Category", column: "categoryId", labels: names("category"), empty: "No category" },
    { key: "knownError", label: "Known error", column: "knownError", boolean: true, labels: fixed(yesNo) },
  ],
  measures: [
    { key: "resolutionHours", label: "Average time to resolve (clock hours)", select: { createdAt: true, resolvedAt: true }, read: (r) => hours(r.createdAt, r.resolvedAt), agg: "avg", format: fmtHours },
  ],
  columns: [
    { key: "ref", label: "Problem", select: { number: true }, read: (r, c) => `${c.itsm.problemPrefix}${r.number}` },
    { key: "title", label: "Title", long: true, select: { title: true }, read: (r) => r.title as string },
    { key: "status", label: "Status", select: { status: true }, read: (r) => PROBLEM_STATUS_LABEL[r.status as keyof typeof PROBLEM_STATUS_LABEL]?.label ?? null },
    { key: "priority", label: "Priority", select: { priority: { select: { name: true } } }, read: (r) => name(r.priority) },
    { key: "technician", label: "Technician", select: { technician: { select: { name: true } } }, read: (r) => name(r.technician) },
    { key: "knownError", label: "Known error", select: { knownError: true }, read: (r) => (r.knownError ? "Yes" : "No") },
    { key: "createdAt", label: "Created", select: { createdAt: true }, read: (r) => r.createdAt as Date },
  ],
  defaultColumns: ["ref", "title", "status", "priority", "technician", "createdAt"],
  filters: [
    { key: "state", label: "Pending or completed", options: [{ value: "open", label: "Pending" }, { value: "done", label: "Completed" }], where: (v) => (v.length === 1 ? { status: v[0] === "open" ? { notIn: ["RESOLVED", "CLOSED", "CANCELLED"] } : { in: ["RESOLVED", "CLOSED", "CANCELLED"] } } : {}) },
    { key: "status", label: "Status", options: Object.entries(PROBLEM_STATUS_LABEL).map(([value, v]) => ({ value, label: v.label })), where: (v) => ({ status: { in: v } }) },
    { key: "group", label: "Group", options: options("technicianGroup"), where: inIds("groupId") },
  ],
  hrefSelect: { number: true },
  href: (r) => `/problems/${r.number}`,
};

// Changes ------------------------------------------------------------------------------------

const changes: Dataset = {
  key: "changes",
  label: "Changes",
  description: "Changes by type, stage, risk and outcome.",
  module: "changes",
  delegate: () => db.change as unknown as Delegate,
  scope: (u) => changeWhereFor(u, "view"),
  dates: [
    { key: "createdAt", label: "Created" },
    { key: "scheduledStart", label: "Scheduled start" },
    { key: "completedAt", label: "Closed" },
  ],
  groups: [
    { key: "stage", label: "Stage", column: "stage", labels: () => new Map(Object.entries(CHANGE_STAGE_LABEL)) },
    { key: "status", label: "Status", column: "statusId", labels: names("stageStatus") },
    { key: "changeType", label: "Change type", column: "changeTypeId", labels: names("changeType"), empty: "No type" },
    { key: "risk", label: "Risk", column: "riskId", labels: names("changeRisk"), empty: "No risk set" },
    { key: "owner", label: "Change owner", column: "ownerId", labels: names("user"), empty: "No owner" },
    { key: "group", label: "Group", column: "groupId", labels: names("technicianGroup"), empty: "No group" },
    { key: "cab", label: "CAB decision", column: "cabStatus", labels: fixed({ NOT_REQUESTED: "Not asked", PENDING: "Waiting", APPROVED: "Approved", REJECTED: "Rejected" }) },
  ],
  measures: [],
  columns: [
    { key: "ref", label: "Change", select: { number: true }, read: (r, c) => `${c.itsm.changePrefix}${r.number}` },
    { key: "title", label: "Title", long: true, select: { title: true }, read: (r) => r.title as string },
    { key: "changeType", label: "Type", select: { changeType: { select: { name: true } } }, read: (r) => name(r.changeType) },
    { key: "stage", label: "Stage", select: { stage: true }, read: (r) => CHANGE_STAGE_LABEL[r.stage as string] ?? null },
    { key: "status", label: "Status", select: { status: { select: { name: true } } }, read: (r) => name(r.status) },
    { key: "risk", label: "Risk", select: { risk: { select: { name: true } } }, read: (r) => name(r.risk) },
    { key: "owner", label: "Owner", select: { owner: { select: { name: true } } }, read: (r) => name(r.owner) },
    { key: "scheduledStart", label: "Scheduled start", select: { scheduledStart: true }, read: (r) => r.scheduledStart as Date | null },
  ],
  defaultColumns: ["ref", "title", "changeType", "stage", "status", "scheduledStart"],
  filters: [
    { key: "changeType", label: "Change type", options: options("changeType"), where: inIds("changeTypeId") },
    { key: "open", label: "Open or closed", options: [{ value: "open", label: "Open" }, { value: "closed", label: "Closed" }], where: (v) => (v.length === 1 ? { completedAt: v[0] === "open" ? null : { not: null } } : {}) },
  ],
  hrefSelect: { number: true },
  href: (r) => `/changes/${r.number}`,
};

const releases: Dataset = {
  key: "releases",
  label: "Releases",
  description: "Releases by stage and status.",
  module: "releases",
  delegate: () => db.release as unknown as Delegate,
  scope: (u) => releaseWhereFor(u, "view"),
  dates: [
    { key: "createdAt", label: "Created" },
    { key: "completedAt", label: "Closed" },
  ],
  groups: [
    { key: "stage", label: "Stage", column: "stage", labels: () => new Map(Object.entries(RELEASE_STAGE_LABEL)) },
    { key: "status", label: "Status", column: "statusId", labels: names("stageStatus") },
    { key: "manager", label: "Release manager", column: "managerId", labels: names("user"), empty: "No manager" },
  ],
  measures: [],
  columns: [
    { key: "ref", label: "Release", select: { number: true }, read: (r, c) => `${c.itsm.releasePrefix}${r.number}` },
    { key: "title", label: "Title", long: true, select: { title: true }, read: (r) => r.title as string },
    { key: "stage", label: "Stage", select: { stage: true }, read: (r) => RELEASE_STAGE_LABEL[r.stage as string] ?? null },
    { key: "status", label: "Status", select: { status: { select: { name: true } } }, read: (r) => name(r.status) },
    { key: "createdAt", label: "Created", select: { createdAt: true }, read: (r) => r.createdAt as Date },
  ],
  defaultColumns: ["ref", "title", "stage", "status", "createdAt"],
  filters: [{ key: "open", label: "Pending or completed", options: [{ value: "open", label: "Pending" }, { value: "done", label: "Completed" }], where: (v) => (v.length === 1 ? { completedAt: v[0] === "open" ? null : { not: null } } : {}) }],
  hrefSelect: { number: true },
  href: (r) => `/releases/${r.number}`,
};

// Assets -------------------------------------------------------------------------------------

const assets: Dataset = {
  key: "assets",
  label: "Assets",
  description: "Hardware and other assets by state, product and place.",
  module: "assets",
  delegate: () => db.asset as unknown as Delegate,
  scope: (u) => assetWhereFor(u, "view"),
  dates: [
    { key: "createdAt", label: "Added" },
    { key: "purchaseDate", label: "Purchased" },
    { key: "warrantyExpiry", label: "Warranty ends" },
  ],
  groups: [
    { key: "state", label: "State", column: "stateId", labels: names("assetState") },
    { key: "product", label: "Product", column: "productId", labels: names("product") },
    {
      key: "productType",
      label: "Product type",
      select: { product: { select: { productTypeId: true } } },
      read: (r) => (get(r, "product.productTypeId") as string) ?? null,
      labels: names("productType"),
    },
    { key: "site", label: "Site", column: "siteId", labels: names("site"), empty: "No site" },
    { key: "department", label: "Department", column: "departmentId", labels: names("department"), empty: "No department" },
    { key: "vendor", label: "Vendor", column: "vendorId", labels: names("vendor"), empty: "No vendor" },
    { key: "user", label: "Assigned to", column: "userId", labels: names("user"), empty: "Unassigned" },
  ],
  measures: [
    { key: "purchaseCost", label: "Total purchase cost", select: { purchaseCost: true }, read: (r) => (r.purchaseCost == null ? null : Number(r.purchaseCost)), agg: "sum", format: fmtMoney },
  ],
  columns: [
    { key: "tag", label: "Tag", select: { tag: true }, read: (r) => r.tag as string },
    { key: "name", label: "Name", select: { name: true }, read: (r) => r.name as string },
    { key: "product", label: "Product", select: { product: { select: { name: true } } }, read: (r) => name(r.product) },
    { key: "state", label: "State", select: { state: { select: { name: true } } }, read: (r) => name(r.state) },
    { key: "user", label: "Assigned to", select: { user: { select: { name: true } } }, read: (r) => name(r.user) },
    { key: "site", label: "Site", select: { site: { select: { name: true } } }, read: (r) => name(r.site) },
    { key: "purchaseCost", label: "Purchase cost", select: { purchaseCost: true }, read: (r) => (r.purchaseCost == null ? null : Number(r.purchaseCost)) },
    { key: "warrantyExpiry", label: "Warranty ends", select: { warrantyExpiry: true }, read: (r) => r.warrantyExpiry as Date | null },
  ],
  defaultColumns: ["tag", "name", "product", "state", "user", "site"],
  filters: [
    { key: "state", label: "State", options: options("assetState"), where: inIds("stateId") },
    { key: "site", label: "Site", options: options("site"), where: inIds("siteId") },
  ],
  hrefSelect: { id: true },
  href: (r) => `/assets/${r.id}`,
};

// Satisfaction survey ---------------------------------------------------------------------------

const surveys: Dataset = {
  key: "surveys",
  label: "Survey responses",
  description: "Satisfaction scores (average of the 1-5 ratings) on answered surveys.",
  module: "requests",
  delegate: () => db.surveyResponse as unknown as Delegate,
  scope: (u) => {
    const r = requestWhereFor(u, "view");
    return r ? { request: r, respondedAt: { not: null } } : null;
  },
  dates: [{ key: "respondedAt", label: "Answered" }],
  groups: [
    { key: "technician", label: "Technician", select: { request: { select: { technicianId: true } } }, read: (r) => (get(r, "request.technicianId") as string) ?? null, labels: names("user"), empty: "Unassigned" },
    { key: "group", label: "Group", select: { request: { select: { groupId: true } } }, read: (r) => (get(r, "request.groupId") as string) ?? null, labels: names("technicianGroup"), empty: "No group" },
  ],
  measures: [{ key: "score", label: "Average score (1 to 5)", select: { score: true }, read: (r) => (typeof r.score === "number" ? r.score : null), agg: "avg", format: (n) => n.toFixed(2) }],
  columns: [
    { key: "request", label: "Request", select: { request: { select: { number: true, kind: true } } }, read: (r, c) => formatRef(r.request as { number: number; kind: "INCIDENT" | "SERVICE_REQUEST" }, c.requests) },
    { key: "score", label: "Score", select: { score: true }, read: (r) => (typeof r.score === "number" ? Number(r.score.toFixed(2)) : null) },
    { key: "comment", label: "Comment", select: { comment: true }, read: (r) => (r.comment as string) ?? null },
    { key: "respondedAt", label: "Answered", select: { respondedAt: true }, read: (r) => r.respondedAt as Date },
  ],
  defaultColumns: ["request", "score", "comment", "respondedAt"],
  filters: [],
  hrefSelect: { request: { select: { number: true } } },
  href: (r) => `/requests/${get(r, "request.number")}`,
};

// Knowledge base ----------------------------------------------------------------------------------

const solutions: Dataset = {
  key: "solutions",
  label: "Solutions",
  description: "Knowledge base articles, views and votes.",
  module: "solutions",
  delegate: () => db.solution as unknown as Delegate,
  // SEC-24: only the articles shared with this person, as on the article's page.
  scope: (u) =>
    scopeFor(u.grants, "solutions", "view") ? { isDeleted: false, ...sharedWithWhere({ id: u.id, groupIds: u.groupIds, canApprove: !!scopeFor(u.grants, "solutions", "approve") }) } : null,
  dates: [
    { key: "createdAt", label: "Created" },
    { key: "updatedAt", label: "Updated" },
  ],
  groups: [
    { key: "status", label: "Status", column: "status", labels: fixed({ DRAFT: "Draft", PENDING_APPROVAL: "Pending approval", APPROVED: "Published", REJECTED: "Sent back" }) },
    { key: "topic", label: "Topic", column: "topicId", labels: names("solutionTopic"), empty: "No topic" },
    { key: "author", label: "Author", column: "authorId", labels: names("user"), empty: "Unknown" },
    { key: "public", label: "Visible in the portal", column: "isPublic", boolean: true, labels: fixed(yesNo) },
  ],
  measures: [
    { key: "views", label: "Total views", select: { views: true }, read: (r) => Number(r.views ?? 0), agg: "sum", format: (n) => String(Math.round(n)) },
    { key: "helpful", label: "Total helpful votes", select: { helpfulCount: true }, read: (r) => Number(r.helpfulCount ?? 0), agg: "sum", format: (n) => String(Math.round(n)) },
  ],
  columns: [
    { key: "number", label: "Number", select: { number: true }, read: (r, c) => `${c.solutionPrefix}${r.number}` },
    { key: "title", label: "Title", long: true, select: { title: true }, read: (r) => r.title as string },
    { key: "status", label: "Status", select: { status: true }, read: (r) => r.status as string },
    { key: "views", label: "Views", select: { views: true }, read: (r) => Number(r.views ?? 0) },
    { key: "helpful", label: "Helpful votes", select: { helpfulCount: true }, read: (r) => Number(r.helpfulCount ?? 0) },
  ],
  defaultColumns: ["number", "title", "status", "views", "helpful"],
  filters: [],
  hrefSelect: { number: true },
  href: (r) => `/solutions/${r.number}`,
};

// Contracts and purchase orders -------------------------------------------------------------

const contracts: Dataset = {
  key: "contracts",
  label: "Contracts",
  description: "Vendor contracts by type, vendor and end date.",
  module: "contracts",
  delegate: () => db.contract as unknown as Delegate,
  scope: (u) => contractWhereFor(u, "view"),
  dates: [
    { key: "endDate", label: "Ends" },
    { key: "startDate", label: "Starts" },
    { key: "createdAt", label: "Added" },
  ],
  groups: [
    { key: "type", label: "Contract type", column: "contractTypeId", labels: names("contractType"), empty: "No type" },
    { key: "vendor", label: "Vendor", column: "vendorId", labels: names("vendor"), empty: "No vendor" },
    { key: "owner", label: "Owner", column: "ownerId", labels: names("user"), empty: "No owner" },
  ],
  measures: [{ key: "value", label: "Total contract value", select: { value: true }, read: (r) => (r.value == null ? null : Number(r.value)), agg: "sum", format: fmtMoney }],
  columns: [
    { key: "ref", label: "Contract", select: { number: true }, read: (r) => `#${r.number}` },
    { key: "name", label: "Name", select: { name: true }, read: (r) => r.name as string },
    { key: "vendor", label: "Vendor", select: { vendor: { select: { name: true } } }, read: (r) => name(r.vendor) },
    { key: "endDate", label: "Ends", select: { endDate: true }, read: (r) => r.endDate as Date },
    { key: "value", label: "Value", select: { value: true }, read: (r) => (r.value == null ? null : Number(r.value)) },
  ],
  defaultColumns: ["ref", "name", "vendor", "endDate", "value"],
  filters: [{ key: "type", label: "Contract type", options: options("contractType"), where: inIds("contractTypeId") }],
  hrefSelect: { id: true },
  href: (r) => `/contracts/${r.id}`,
};

const purchases: Dataset = {
  key: "purchases",
  label: "Purchase orders",
  description: "Orders by status, vendor and cost centre.",
  module: "purchases",
  delegate: () => db.purchaseOrder as unknown as Delegate,
  scope: (u) => purchaseWhereFor(u, "view"),
  dates: [
    { key: "createdAt", label: "Raised" },
    { key: "decidedAt", label: "Approved or rejected" },
    { key: "orderedAt", label: "Ordered" },
  ],
  groups: [
    { key: "status", label: "Status", column: "status", labels: () => new Map(Object.entries(PURCHASE_STATUS_LABEL).map(([k, v]) => [k, v.label])) },
    { key: "vendor", label: "Vendor", column: "vendorId", labels: names("vendor"), empty: "No vendor" },
    { key: "costCenter", label: "Cost centre", column: "costCenterId", labels: names("costCenter"), empty: "No cost centre" },
    { key: "requester", label: "Raised by", column: "requestedById", labels: names("user") },
  ],
  measures: [
    {
      key: "total",
      label: "Total cost",
      select: { lines: { select: { quantity: true, unitPrice: true, taxRate: true } }, discountPercent: true, shippingCost: true, salesTaxPercent: true, taxShipping: true, additionalTaxPercent: true, costAdjustment: true },
      read: (r) => orderTotals((r.lines as LineAmounts[]) ?? [], r as OrderAmounts).total,
      agg: "sum",
      format: fmtMoney,
    },
  ],
  columns: [
    { key: "ref", label: "Order", select: { number: true }, read: (r) => `#${r.number}` },
    { key: "title", label: "Title", long: true, select: { title: true }, read: (r) => r.title as string },
    { key: "status", label: "Status", select: { status: true }, read: (r) => PURCHASE_STATUS_LABEL[r.status as keyof typeof PURCHASE_STATUS_LABEL]?.label ?? null },
    { key: "vendor", label: "Vendor", select: { vendor: { select: { name: true } } }, read: (r) => name(r.vendor) },
    { key: "createdAt", label: "Raised", select: { createdAt: true }, read: (r) => r.createdAt as Date },
  ],
  defaultColumns: ["ref", "title", "status", "vendor", "createdAt"],
  filters: [{ key: "status", label: "Status", options: Object.entries(PURCHASE_STATUS_LABEL).map(([value, v]) => ({ value, label: v.label })), where: (v) => ({ status: { in: v } }) }],
  hrefSelect: { id: true },
  href: (r) => `/purchases/${r.id}`,
};

// Time spent on requests ------------------------------------------------------------------

const worklogs: Dataset = {
  key: "worklogs",
  label: "Time spent on requests",
  description: "Logged time by technician, type and request.",
  module: "requests",
  delegate: () => db.worklog as unknown as Delegate,
  scope: (u) => {
    const w = requestWhereFor(u, "view");
    return w ? { request: w } : null;
  },
  dates: [{ key: "startedAt", label: "Worked on" }],
  groups: [
    { key: "technician", label: "Technician", column: "technicianId", labels: names("user") },
    { key: "type", label: "Worklog type", column: "worklogTypeId", labels: names("worklogType"), empty: "No type" },
    { key: "group", label: "Request group", select: { request: { select: { group: { select: { name: true } } } } }, read: (r) => name(get(r, "request.group")) },
    { key: "category", label: "Request category", select: { request: { select: { category: { select: { name: true } } } } }, read: (r) => name(get(r, "request.category")) },
    // Phase 424: the time a customer, or a service contract, took.
    { key: "customer", label: "Customer", select: { request: { select: { customer: { select: { name: true } } } } }, read: (r) => name(get(r, "request.customer")), empty: "No customer" },
    { key: "serviceContract", label: "Service contract", select: { request: { select: { serviceContract: { select: { name: true } } } } }, read: (r) => name(get(r, "request.serviceContract")), empty: "No service contract" },
  ],
  measures: [
    { key: "hours", label: "Hours logged", select: { minutes: true }, read: (r) => (r.minutes as number) / 60, agg: "sum", format: fmtHours },
    { key: "cost", label: "Cost (time and other charges)", select: { cost: true, otherCharges: true }, read: (r) => Number(r.cost) + Number(r.otherCharges), agg: "sum", format: fmtMoney },
  ],
  columns: [
    { key: "request", label: "Request", select: { request: { select: { number: true, kind: true } } }, read: (r, c) => formatRef(r.request as { number: number; kind: "INCIDENT" | "SERVICE_REQUEST" }, c.requests) },
    { key: "subject", label: "Subject", long: true, select: { request: { select: { subject: true } } }, read: (r) => get(r, "request.subject") as string },
    { key: "technician", label: "Technician", select: { technician: { select: { name: true } } }, read: (r) => name(r.technician) },
    { key: "type", label: "Type", select: { worklogType: { select: { name: true } } }, read: (r) => name(r.worklogType) },
    { key: "startedAt", label: "Worked on", select: { startedAt: true }, read: (r) => r.startedAt as Date },
    { key: "hours", label: "Hours", select: { minutes: true }, read: (r) => Math.round(((r.minutes as number) / 60) * 100) / 100 },
    { key: "description", label: "Description", long: true, select: { description: true }, read: (r) => (r.description as string | null) ?? null },
  ],
  defaultColumns: ["request", "subject", "technician", "type", "startedAt", "hours"],
  filters: [
    { key: "technician", label: "Technician", options: options("user", { userType: "TECHNICIAN" }), where: inIds("technicianId") },
    { key: "type", label: "Worklog type", options: options("worklogType"), where: inIds("worklogTypeId") },
    { key: "customer", label: "Customer", options: options("customer"), where: (v) => ({ request: { customerId: { in: v } } }) },
  ],
  hrefSelect: { request: { select: { number: true } } },
  href: (r) => `/requests/${get(r, "request.number")}`,
};

// Service contracts (Phase 424) ---------------------------------------------------------------

const TERM = { startDate: true, endDate: true, canceledAt: true, notifyDaysBefore: true };
const VISITS = { visits: { select: { plannedFor: true, doneOn: true } } };
const contractStatus = (r: Row) => SERVICE_CONTRACT_STATE_LABEL[serviceContractState(r as unknown as Parameters<typeof serviceContractState>[0])].label;
const visitStates = (r: Row) => ((r.visits as { plannedFor: Date; doneOn: Date | null }[] | undefined) ?? []).map((v) => visitState(v));
const visitStatus = (r: Row) => VISIT_STATE_LABEL[visitState(r as unknown as Parameters<typeof visitState>[0])].label;
/** A visit not done by the end of its day (with the half day of grace) is missed. */
const missedBefore = () => new Date(Date.now() - 1.5 * DAY_MS);

const serviceContracts: Dataset = {
  key: "serviceContracts",
  label: "Service contracts",
  description: "Contracts held with customers: term, value, status and visits.",
  module: "contracts",
  delegate: () => db.serviceContract as unknown as Delegate,
  scope: (u) => serviceContractWhereFor(u, "view"),
  dates: [
    { key: "endDate", label: "Ends" },
    { key: "startDate", label: "Starts" },
    { key: "createdAt", label: "Added" },
  ],
  groups: [
    { key: "customer", label: "Customer", column: "customerId", labels: names("customer") },
    { key: "kind", label: "Kind", column: "kind", labels: fixed(KIND_SHORT) },
    { key: "owner", label: "Owner", column: "ownerId", labels: names("user"), empty: "No owner" },
    { key: "state", label: "Status", select: TERM, read: contractStatus },
  ],
  measures: [
    { key: "value", label: "Total contract value", select: { value: true }, read: (r) => (r.value == null ? null : Number(r.value)), agg: "sum", format: fmtMoney },
    { key: "visitsDone", label: "Visits done", select: VISITS, read: (r) => visitStates(r).filter((s) => s === "DONE").length, agg: "sum", format: fmtCount },
    { key: "visitsMissed", label: "Visits missed", select: VISITS, read: (r) => visitStates(r).filter((s) => s === "MISSED").length, agg: "sum", format: fmtCount },
  ],
  columns: [
    { key: "ref", label: "Contract", select: { number: true }, read: (r) => serviceContractRef(r.number as number) },
    { key: "name", label: "Name", select: { name: true }, read: (r) => r.name as string },
    { key: "customer", label: "Customer", select: { customer: { select: { name: true } } }, read: (r) => name(r.customer) },
    { key: "kind", label: "Kind", select: { kind: true }, read: (r) => KIND_SHORT[r.kind as keyof typeof KIND_SHORT] },
    { key: "startDate", label: "Starts", select: { startDate: true }, read: (r) => r.startDate as Date },
    { key: "endDate", label: "Ends", select: { endDate: true }, read: (r) => r.endDate as Date },
    { key: "value", label: "Value", select: { value: true }, read: (r) => (r.value == null ? null : Number(r.value)) },
    { key: "state", label: "Status", select: TERM, read: contractStatus },
    {
      key: "visits",
      label: "Visits",
      select: VISITS,
      read: (r) => {
        const all = visitStates(r);
        const missed = all.filter((s) => s === "MISSED").length;
        return all.length ? `${all.filter((s) => s === "DONE").length} of ${all.length} done${missed ? `, ${missed} missed` : ""}` : null;
      },
    },
    { key: "owner", label: "Owner", select: { owner: { select: { name: true } } }, read: (r) => name(r.owner) },
    // Phase 429: what the six-step form adds.
    { key: "contractNo", label: "Contract number", select: { contractNo: true }, read: (r) => (r.contractNo as string | null) ?? null },
    { key: "customerRef", label: "PO or agreement reference", select: { customerRef: true }, read: (r) => (r.customerRef as string | null) ?? null },
    { key: "contact", label: "Customer contact", select: { contactName: true, contactEmail: true }, read: (r) => [r.contactName, r.contactEmail].filter(Boolean).join(", ") || null },
    { key: "supportHours", label: "Support hours", select: { supportHours: true }, read: (r) => SUPPORT_HOURS[r.supportHours as keyof typeof SUPPORT_HOURS] ?? null },
    { key: "uptimeTarget", label: "Uptime target (%)", select: { uptimeTarget: true }, read: (r) => (r.uptimeTarget == null ? null : Number(r.uptimeTarget)) },
    { key: "gstRate", label: "GST rate (%)", select: { gstRate: true }, read: (r) => (r.gstRate == null ? null : Number(r.gstRate)) },
    { key: "total", label: "Value including GST", select: { value: true, gstRate: true }, read: (r) => withTax(r.value == null ? null : Number(r.value), r.gstRate == null ? null : Number(r.gstRate))?.total ?? null },
    { key: "billing", label: "Billing", select: { billing: true }, read: (r) => SERVICE_BILLING[r.billing as keyof typeof SERVICE_BILLING] ?? null },
    { key: "renewalMethod", label: "Renewal method", select: { renewalMethod: true }, read: (r) => RENEWAL_METHOD[r.renewalMethod as keyof typeof RENEWAL_METHOD] ?? null },
    { key: "renewalOwner", label: "Renewal owner", select: { renewalOwner: { select: { name: true } } }, read: (r) => name(r.renewalOwner) },
    { key: "noticeBy", label: "Notice deadline", select: { endDate: true, noticeDays: true }, read: (r) => (r.noticeDays == null ? null : daysBeforeEnd(r.endDate as Date, r.noticeDays as number)) },
  ],
  defaultColumns: ["ref", "name", "customer", "kind", "endDate", "value", "state", "visits"],
  filters: [
    { key: "customer", label: "Customer", options: options("customer"), where: inIds("customerId") },
    { key: "kind", label: "Kind", options: Object.entries(KIND_SHORT).map(([value, label]) => ({ value, label })), where: (v) => ({ kind: { in: v } }) },
    {
      key: "ending",
      label: "Ending within",
      options: [30, 60, 90, 180].map((d) => ({ value: String(d), label: `${d} days` })),
      // Still in force, not renewed, and its last day inside the longest window ticked.
      where: (v) => {
        const days = Math.max(0, ...v.map(Number).filter((n) => Number.isFinite(n) && n > 0 && n <= 3660));
        return days ? { canceledAt: null, renewedBy: null, endDate: { gte: new Date(Date.now() - DAY_MS), lte: new Date(Date.now() + days * DAY_MS) } } : {};
      },
    },
  ],
  hrefSelect: { id: true },
  href: (r) => `/service-contracts/${r.id}`,
};

const serviceVisits: Dataset = {
  key: "serviceVisits",
  label: "Service contract visits",
  description: "Preventive visits planned and done under service contracts.",
  module: "contracts",
  delegate: () => db.serviceVisit as unknown as Delegate,
  scope: (u) => {
    const w = serviceContractWhereFor(u, "view");
    return w ? { contract: w } : null;
  },
  dates: [
    { key: "plannedFor", label: "Planned for" },
    { key: "doneOn", label: "Done on" },
  ],
  groups: [
    { key: "customer", label: "Customer", select: { contract: { select: { customer: { select: { name: true } } } } }, read: (r) => name(get(r, "contract.customer")) },
    { key: "contract", label: "Service contract", column: "contractId", labels: names("serviceContract") },
    { key: "site", label: "Site", column: "siteId", labels: names("site"), empty: "No site" },
    { key: "state", label: "Status", select: { plannedFor: true, doneOn: true }, read: visitStatus },
    { key: "doneBy", label: "Done by", column: "doneById", labels: names("user"), empty: "Not done" },
  ],
  measures: [],
  columns: [
    { key: "contract", label: "Contract", select: { contract: { select: { number: true, name: true } } }, read: (r) => `${serviceContractRef(get(r, "contract.number") as number)} ${get(r, "contract.name")}` },
    { key: "customer", label: "Customer", select: { contract: { select: { customer: { select: { name: true } } } } }, read: (r) => name(get(r, "contract.customer")) },
    { key: "site", label: "Site", select: { site: { select: { name: true } } }, read: (r) => name(r.site) },
    { key: "plannedFor", label: "Planned for", select: { plannedFor: true }, read: (r) => r.plannedFor as Date },
    { key: "state", label: "Status", select: { plannedFor: true, doneOn: true }, read: visitStatus },
    { key: "doneOn", label: "Done on", select: { doneOn: true }, read: (r) => r.doneOn as Date | null },
    { key: "doneBy", label: "Done by", select: { doneBy: { select: { name: true } } }, read: (r) => name(r.doneBy) },
    { key: "note", label: "Note", long: true, select: { note: true }, read: (r) => (r.note as string | null) ?? null },
  ],
  defaultColumns: ["contract", "customer", "site", "plannedFor", "state", "doneOn", "doneBy"],
  filters: [
    {
      key: "state",
      label: "Status",
      options: [
        { value: "done", label: "Done" },
        { value: "missed", label: "Missed" },
        { value: "todo", label: "Still to do" },
      ],
      where: (v) => {
        const parts = [
          ...(v.includes("done") ? [{ doneOn: { not: null } }] : []),
          ...(v.includes("missed") ? [{ doneOn: null, plannedFor: { lt: missedBefore() } }] : []),
          ...(v.includes("todo") ? [{ doneOn: null, plannedFor: { gte: missedBefore() } }] : []),
        ];
        return parts.length ? { OR: parts } : {};
      },
    },
    { key: "customer", label: "Customer", options: options("customer"), where: (v) => ({ contract: { customerId: { in: v } } }) },
  ],
  hrefSelect: { contractId: true },
  href: (r) => `/service-contracts/${r.contractId}`,
};

// Projects ----------------------------------------------------------------------------------

const projectHours = (r: Row) => ((r.timeEntries as { minutes: number }[] | undefined) ?? []).reduce((s, t) => s + t.minutes, 0) / 60;
const projectOverdue = (r: Row) => r.endDate instanceof Date && r.endDate < new Date() && get(r, "status.statusType") !== "COMPLETED";

const projects: Dataset = {
  key: "projects",
  label: "Projects",
  description: "Projects by status, type and manager, with estimated and actual hours.",
  module: "projects",
  delegate: () => db.project as unknown as Delegate,
  scope: (u) => projectWhereFor(u, "view"),
  dates: [
    { key: "createdAt", label: "Created" },
    { key: "startDate", label: "Starts" },
    { key: "endDate", label: "Ends" },
  ],
  groups: [
    { key: "status", label: "Status", column: "statusId", labels: names("projectStatus") },
    { key: "type", label: "Project type", column: "typeId", labels: names("projectType"), empty: "No type" },
    { key: "owner", label: "Project manager", column: "ownerId", labels: names("user"), empty: "No manager" },
    { key: "overdue", label: "Overdue", select: { endDate: true, status: { select: { statusType: true } } }, read: (r) => (projectOverdue(r) ? "Overdue" : "On time") },
    { key: "hoursOver", label: "Hours against estimate", select: { estimatedHours: true, timeEntries: { select: { minutes: true } } }, read: (r) => (r.estimatedHours == null ? "No estimate" : projectHours(r) > (r.estimatedHours as number) ? "Over the estimate" : "Within the estimate") },
  ],
  measures: [
    { key: "estimatedHours", label: "Estimated hours", select: { estimatedHours: true }, read: (r) => (r.estimatedHours as number | null) ?? null, agg: "sum", format: fmtHours },
    { key: "actualHours", label: "Actual hours (time logged)", select: { timeEntries: { select: { minutes: true } } }, read: projectHours, agg: "sum", format: fmtHours },
    { key: "actualCost", label: "Actual cost (time logged)", select: { timeEntries: { select: { cost: true, otherCharges: true } } }, read: (r) => totalCost((r.timeEntries as { cost: unknown; otherCharges: unknown }[]) ?? []), agg: "sum", format: fmtMoney },
  ],
  columns: [
    { key: "title", label: "Project", select: { title: true }, read: (r) => r.title as string },
    { key: "status", label: "Status", select: { status: { select: { name: true } } }, read: (r) => name(r.status) },
    { key: "owner", label: "Manager", select: { owner: { select: { name: true } } }, read: (r) => name(r.owner) },
    { key: "startDate", label: "Starts", select: { startDate: true }, read: (r) => r.startDate as Date | null },
    { key: "endDate", label: "Ends", select: { endDate: true }, read: (r) => r.endDate as Date | null },
    { key: "estimatedHours", label: "Estimated hours", select: { estimatedHours: true }, read: (r) => (r.estimatedHours as number | null) ?? null },
    { key: "actualHours", label: "Actual hours", select: { timeEntries: { select: { minutes: true } } }, read: (r) => Math.round(projectHours(r) * 10) / 10 },
  ],
  defaultColumns: ["title", "status", "owner", "endDate", "estimatedHours", "actualHours"],
  filters: [
    { key: "status", label: "Status", options: options("projectStatus"), where: inIds("statusId") },
    { key: "type", label: "Project type", options: options("projectType"), where: inIds("typeId") },
    { key: "open", label: "Open or closed", options: [{ value: "open", label: "Open" }, { value: "closed", label: "Closed" }], where: (v) => (v.length === 1 ? { status: { statusType: v[0] === "open" ? "PENDING" : "COMPLETED" } } : {}) },
  ],
  hrefSelect: { id: true },
  href: (r) => `/projects/${r.id}`,
};

// Asset loans -------------------------------------------------------------------------------

const loanState = (r: Row) => (r.returnedAt ? "Returned" : r.dueAt instanceof Date && r.dueAt < new Date() ? "Overdue" : "On loan");

const loans: Dataset = {
  key: "loans",
  label: "Asset loans",
  description: "Assets lent to people and departments: on loan, overdue and returned.",
  module: "assets",
  delegate: () => db.assetLoan as unknown as Delegate,
  scope: (u) => {
    const w = assetWhereFor(u, "view");
    return w ? { asset: w } : null;
  },
  dates: [
    { key: "loanedAt", label: "Lent" },
    { key: "dueAt", label: "Due back" },
    { key: "returnedAt", label: "Returned" },
  ],
  groups: [
    { key: "state", label: "State", select: { returnedAt: true, dueAt: true }, read: loanState },
    { key: "user", label: "Borrower", column: "userId", labels: names("user"), empty: "Lent to a department" },
    { key: "department", label: "Department", column: "departmentId", labels: names("department"), empty: "Lent to a person" },
    { key: "productType", label: "Product type", select: { asset: { select: { product: { select: { productType: { select: { name: true } } } } } } }, read: (r) => name(get(r, "asset.product.productType")) },
  ],
  measures: [
    { key: "days", label: "Average days lent", select: { loanedAt: true, returnedAt: true }, read: (r) => (hours(r.loanedAt, r.returnedAt ?? new Date()) ?? 0) / 24, agg: "avg", format: (n) => `${n.toFixed(1)} days` },
  ],
  columns: [
    { key: "asset", label: "Asset", select: { asset: { select: { name: true, tag: true } } }, read: (r) => `${get(r, "asset.tag")} ${get(r, "asset.name")}` },
    { key: "user", label: "Borrower", select: { user: { select: { name: true } }, department: { select: { name: true } } }, read: (r) => name(r.user ?? r.department) },
    { key: "loanedAt", label: "Lent", select: { loanedAt: true }, read: (r) => r.loanedAt as Date },
    { key: "dueAt", label: "Due back", select: { dueAt: true }, read: (r) => r.dueAt as Date },
    { key: "returnedAt", label: "Returned", select: { returnedAt: true }, read: (r) => r.returnedAt as Date | null },
    { key: "state", label: "State", select: { returnedAt: true, dueAt: true }, read: loanState },
  ],
  defaultColumns: ["asset", "user", "loanedAt", "dueAt", "returnedAt", "state"],
  filters: [
    {
      key: "state",
      label: "State",
      options: [
        { value: "out", label: "On loan (including overdue)" },
        { value: "overdue", label: "Overdue" },
        { value: "returned", label: "Returned" },
      ],
      where: (v) => ({
        OR: v.map((x) => (x === "returned" ? { returnedAt: { not: null } } : x === "overdue" ? { returnedAt: null, dueAt: { lt: new Date() } } : { returnedAt: null })),
      }),
    },
  ],
  hrefSelect: { assetId: true },
  href: (r) => `/assets/${r.assetId}`,
};

export const DATASETS: Record<string, Dataset> = Object.fromEntries(
  [requests, problems, changes, releases, assets, surveys, solutions, contracts, serviceContracts, serviceVisits, purchases, worklogs, projects, loans].map((d) => [d.key, d]),
);

export function availableDatasets(user: CurrentUser) {
  return Object.values(DATASETS).filter((d) => d.scope(user) !== null);
}

// Additional request fields -------------------------------------------------------------

/**
 * A dataset with the active additional fields added (requests only): every field as a column,
 * all but multi-line text as a grouping, and pick lists and check boxes as filters. Groupings
 * read the stored value from each row, so they use the row-capped path with its partial note.
 */
export async function withCustomFields(ds: Dataset): Promise<Dataset> {
  if (ds.key !== "requests") return ds;
  const defs = await db.customField.findMany({ where: { isActive: true }, orderBy: [{ sortOrder: "asc" }, { label: "asc" }] });
  if (defs.length === 0) return ds;
  const valueOf = (r: Row, key: string) => parseValues(r.customFields)[key];
  const groups: GroupDef[] = [];
  const columns: ColumnDef[] = [];
  const filters: FilterDef[] = [];
  for (const d of defs) {
    const key = `cf.${d.key}`;
    const opts = parseOptions(d.options);
    columns.push({ key, label: d.label, select: { customFields: true }, read: (r) => formatCustomValue(d, valueOf(r, d.key)) || null });
    if (d.type !== "TEXTAREA") {
      groups.push({
        key,
        label: d.label,
        select: { customFields: true },
        // A multi-select value groups by its whole combination, in a stable order.
        read: (r) => {
          const v = valueOf(r, d.key);
          if (v === undefined || v === "" || v === false) return null;
          return Array.isArray(v) ? [...v].sort().join(",") || null : String(v);
        },
        labels: (keys) => new Map(keys.map((k) => [k, d.type === "CHECKBOX" ? (k === "true" ? "Ticked" : k) : formatCustomValue(d, d.type === "MULTI_SELECT" ? k.split(",") : k)])),
        empty: `No ${d.label.toLowerCase()}`,
      });
    }
    if (d.type === "SELECT" || d.type === "MULTI_SELECT") {
      filters.push({
        key,
        label: d.label,
        options: opts.map((o) => ({ value: o.key, label: o.label })),
        // JSON path filters: equality for a pick list, containment for a multi-select.
        where: (values) => ({
          OR: values.map((v) => ({ customFields: d.type === "SELECT" ? { path: [d.key], equals: v } : { path: [d.key], array_contains: [v] } })),
        }),
      });
    } else if (d.type === "CHECKBOX") {
      filters.push({ key, label: d.label, options: [{ value: "true", label: "Ticked" }], where: () => ({ customFields: { path: [d.key], equals: true } }) });
    }
  }
  return { ...ds, groups: [...ds.groups, ...groups], columns: [...ds.columns, ...columns], filters: [...ds.filters, ...filters] };
}

/** The dataset for a key, with additional fields where they apply; null when unknown. */
export async function resolveDataset(key: string) {
  const ds = DATASETS[key];
  return ds ? withCustomFields(ds) : null;
}
