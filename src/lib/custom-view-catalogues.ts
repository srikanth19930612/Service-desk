// The change, release, problem, project and purchase order lists' custom view columns (the reference's "New custom
// view" columns that have something behind them here). No database: the filters and tests use them as they are.
import { APPROVED_CHANGE } from "@/lib/changes/list";
import { CHANGE_STAGES } from "@/lib/changes/stages";
import { PROBLEM_STATUS_LABEL, PROBLEM_STATUSES } from "@/lib/problems/labels";
import { PURCHASE_STATUS_LABEL, PURCHASE_STATUSES } from "@/lib/purchases/labels";
import type { CriteriaField, CustomKind, FieldCatalogue, Option } from "@/lib/record-criteria";
import { RELEASE_STAGES } from "@/lib/releases/stages";

/** The lists with custom views, as kept in SavedView.module. */
export const VIEW_MODULES = ["changes", "releases", "problems", "projects", "purchases"] as const;
export type ViewModule = (typeof VIEW_MODULES)[number];
export const isViewModule = (v: unknown): v is ViewModule => typeof v === "string" && (VIEW_MODULES as readonly string[]).includes(v);

const ref = (label: string, column: string, source: string, nullable = true): CriteriaField => ({ kind: "ref", label, column, source, nullable });
const date = (label: string, column: string, nullable = true): CriteriaField => ({ kind: "date", label, column, nullable });
/** Phase 225: a number every record holds (amounts and rates default to 0). */
const amount = (label: string, column: string, integer = false): CriteriaField => ({ kind: "number", label, column, nullable: false, ...(integer ? { integer } : {}) });
const text = (label: string, column: string): CriteriaField => ({ kind: "text", label, path: [column] });
/** Phase 226: a number worked out per record (custom-view-worked.ts); `nullable` when a record can have none. */
const worked = (label: string, name: string, nullable = false): CriteriaField => ({ kind: "worked", label, worked: name, ...(nullable ? { nullable } : {}) });
/** Phase 212: a date of a change stage's own schedule (Phase 205), as the reference's UAT and Release Details. */
const changeStageDate = (label: string, stage: string, column: string): CriteriaField => ({ kind: "date", label, column, nullable: true, via: { relation: "stageSchedules", match: { stage } } });

/** The change list's columns, in the order the builder lists them. */
export const CHANGE_CRITERIA: FieldCatalogue = {
  title: { kind: "text", label: "Title", path: ["title"], nullable: false },
  description: { kind: "text", label: "Description", path: ["description"] },
  statusId: ref("Status", "statusId", "changeStatus", false),
  stage: { kind: "choice", label: "Stage", column: "stage", options: CHANGE_STAGES.map((s) => ({ value: s.key, label: s.label })) },
  // Phase 172's reading of "approved": the CAB or an approval level approved it and nothing is against it.
  approval: {
    kind: "rule",
    label: "Approval status",
    options: [
      { value: "approved", label: "Approved" },
      { value: "notApproved", label: "Not approved" },
    ],
    where: (v) => (v === "approved" ? APPROVED_CHANGE : { NOT: APPROVED_CHANGE }),
  },
  // Phase 367: the CAB's decision, so the Changes dashboard's "Waiting for CAB" opens a list it can narrow by site and group.
  cabStatus: {
    kind: "choice",
    label: "CAB status",
    column: "cabStatus",
    options: [
      { value: "NOT_REQUESTED", label: "Not requested" },
      { value: "PENDING", label: "Waiting for CAB" },
      { value: "APPROVED", label: "Approved by CAB" },
      { value: "REJECTED", label: "Rejected by CAB" },
    ],
  },
  changeTypeId: ref("Change type", "changeTypeId", "changeType"),
  priorityId: ref("Priority", "priorityId", "priority"),
  impactId: ref("Impact", "impactId", "impact"),
  urgencyId: ref("Urgency", "urgencyId", "urgency"),
  riskId: ref("Change risk", "riskId", "risk"),
  reasonId: ref("Reason for change", "reasonId", "reason"),
  categoryId: ref("Category", "categoryId", "category"),
  subCategoryId: ref("Sub category", "subCategoryId", "subCategory"),
  itemId: ref("Item", "itemId", "item"),
  siteId: ref("Site", "siteId", "site"),
  groupId: ref("Group", "groupId", "group"),
  ownerId: ref("Change owner", "ownerId", "technician"),
  managerId: ref("Change manager", "managerId", "technician"),
  requester: { kind: "text", label: "Change requester", path: ["requester", "name"] },
  templateId: ref("Template", "templateId", "changeTemplate"),
  workflowId: ref("Workflow", "workflowId", "workflow", false),
  closureCodeId: ref("Closure code", "closureCodeId", "changeClosure"),
  retrospective: { kind: "flag", label: "Retrospective", column: "retrospective" },
  scheduledStart: date("Scheduled start", "scheduledStart"),
  scheduledEnd: date("Scheduled end", "scheduledEnd"),
  createdAt: date("Created time", "createdAt", false),
  completedAt: date("Completed time", "completedAt"),
  // Phase 212: the reference's Review, UAT and Release Details (the Release stage keeps actual dates only).
  nextReviewAt: date("Next review on", "nextReviewAt"),
  uatScheduledStart: changeStageDate("UAT scheduled start", "uat", "scheduledStart"),
  uatScheduledEnd: changeStageDate("UAT scheduled end", "uat", "scheduledEnd"),
  uatActualStart: changeStageDate("UAT actual start", "uat", "actualStart"),
  uatActualEnd: changeStageDate("UAT actual end", "uat", "actualEnd"),
  releaseActualStart: changeStageDate("Release actual start", "release", "actualStart"),
  releaseActualEnd: changeStageDate("Release actual end", "release", "actualEnd"),
};

/** The release list's columns. */
export const RELEASE_CRITERIA: FieldCatalogue = {
  title: { kind: "text", label: "Title", path: ["title"], nullable: false },
  description: { kind: "text", label: "Description", path: ["description"] },
  statusId: ref("Status", "statusId", "releaseStatus", false),
  stage: { kind: "choice", label: "Stage", column: "stage", options: RELEASE_STAGES.map((s) => ({ value: s.key, label: s.label })) },
  typeId: ref("Release type", "typeId", "releaseType"),
  priorityId: ref("Priority", "priorityId", "priority"),
  impactId: ref("Impact", "impactId", "impact"),
  urgencyId: ref("Urgency", "urgencyId", "urgency"),
  riskId: ref("Risk", "riskId", "risk"),
  reasonId: ref("Reason for release", "reasonId", "reason"),
  categoryId: ref("Category", "categoryId", "category"),
  subCategoryId: ref("Sub category", "subCategoryId", "subCategory"),
  itemId: ref("Item", "itemId", "item"),
  siteId: ref("Site", "siteId", "site"),
  groupId: ref("Group", "groupId", "group"),
  managerId: ref("Release manager", "managerId", "technician"),
  engineerId: ref("Release engineer", "engineerId", "technician"),
  requester: { kind: "text", label: "Release requester", path: ["requester", "name"] },
  templateId: ref("Template", "templateId", "releaseTemplate"),
  closureCodeId: ref("Closure code", "closureCodeId", "releaseClosure"),
  scheduledStart: date("Scheduled start", "scheduledStart"),
  scheduledEnd: date("Scheduled end", "scheduledEnd"),
  createdAt: date("Created time", "createdAt", false),
  completedAt: date("Completed time", "completedAt"),
  // Phase 212: the reference's Last Updated Time and Next Review On.
  updatedAt: date("Last updated time", "updatedAt", false),
  nextReviewAt: date("Next review on", "nextReviewAt"),
};

/**
 * The problem list's columns (Phase 174). Problems are not stage-based: the status is the
 * problem's own, and the approval status is its stored state. The reference's Reported Date and
 * Region have no field here.
 */
export const PROBLEM_CRITERIA: FieldCatalogue = {
  title: { kind: "text", label: "Title", path: ["title"], nullable: false },
  description: { kind: "text", label: "Description", path: ["description"] },
  status: { kind: "choice", label: "Status", column: "status", options: PROBLEM_STATUSES.map((s) => ({ value: s, label: PROBLEM_STATUS_LABEL[s].label })) },
  approvalStatus: {
    kind: "choice",
    label: "Approval status",
    column: "approvalStatus",
    options: [
      { value: "NOT_CONFIGURED", label: "Not configured" },
      { value: "PENDING", label: "Pending approval" },
      { value: "APPROVED", label: "Approved" },
      { value: "REJECTED", label: "Rejected" },
    ],
  },
  knownError: { kind: "flag", label: "Known error", column: "knownError" },
  priorityId: ref("Priority", "priorityId", "priority"),
  impactId: ref("Impact", "impactId", "impact"),
  urgencyId: ref("Urgency", "urgencyId", "urgency"),
  categoryId: ref("Category", "categoryId", "category"),
  subCategoryId: ref("Sub category", "subCategoryId", "subCategory"),
  itemId: ref("Item", "itemId", "item"),
  siteId: ref("Site", "siteId", "site"),
  groupId: ref("Group", "groupId", "group"),
  technicianId: ref("Technician", "technicianId", "technician"),
  // Anyone can report a problem, so it is matched by name, as the change requester is.
  reportedBy: { kind: "text", label: "Reported by", path: ["reportedBy", "name"] },
  templateId: ref("Template", "templateId", "problemTemplate"),
  lifeCycleId: ref("Life cycle", "lifeCycleId", "problemLifeCycle"),
  closureCodeId: ref("Closure code", "closureCodeId", "problemClosure"),
  rootCause: { kind: "text", label: "Root cause", path: ["rootCause"] },
  workaround: { kind: "text", label: "Workaround", path: ["workaround"] },
  createdAt: date("Created date", "createdAt", false),
  updatedAt: date("Updated date", "updatedAt", false),
  dueAt: date("Due by date", "dueAt"),
  resolvedAt: date("Resolved date", "resolvedAt"),
  closedAt: date("Closed date", "closedAt"),
};

/**
 * The project list's columns (Phase 175). The status is the editable project status list. The
 * project manager and requester can be anyone, so they are matched by name. The estimated hours and
 * cost are compared as numbers (Phase 223). Phase 227: % completed, actual hours and actual cost are
 * worked out as the list shows them (the figure entered, else the tasks' progress; the time logged; the
 * cost worked out at closure, else the cost logged).
 */
export const PROJECT_CRITERIA: FieldCatalogue = {
  title: { kind: "text", label: "Title", path: ["title"], nullable: false },
  description: { kind: "text", label: "Description", path: ["description"] },
  code: { kind: "text", label: "Project code", path: ["code"] },
  statusId: ref("Status", "statusId", "projectStatus", false),
  priorityId: ref("Priority", "priorityId", "priority"),
  typeId: ref("Project type", "typeId", "projectType"),
  templateId: ref("Project template", "templateId", "projectTemplate"),
  owner: { kind: "text", label: "Project manager", path: ["owner", "name"] },
  requester: { kind: "text", label: "Project requester", path: ["requester", "name"] },
  departmentId: ref("Department", "departmentId", "department"),
  siteId: ref("Site", "siteId", "site"),
  createdById: ref("Created by", "createdById", "technician"),
  estimatedHours: { kind: "number", label: "Estimated hours", column: "estimatedHours", integer: true },
  estimatedCost: { kind: "number", label: "Estimated cost", column: "estimatedCost" },
  percentComplete: worked("% completed", "project.percent"),
  actualHours: worked("Actual hours", "project.actualHours", true),
  actualCost: worked("Actual cost", "project.actualCost", true),
  startDate: date("Schedule start", "startDate"),
  endDate: date("Schedule end", "endDate"),
  actualStart: date("Actual start", "actualStart"),
  actualEnd: date("Actual end", "actualEnd"),
  projectedEnd: date("Projected end", "projectedEnd"),
  createdAt: date("Created time", "createdAt", false),
  updatedAt: date("Updated time", "updatedAt", false),
};

/**
 * The purchase order list's columns (Phase 180). The status is the order's own list; the people
 * (who asked for it, its owner, who decided) are matched by name. Phase 225 adds the reference's
 * other columns the order keeps: the PO number, the rates and amounts of its totals, the currency
 * (the base currency is "empty") and the delivery and terms text. Phase 226 adds the totals worked out
 * from the lines (sub total, discount, total net, taxes and total cost), as the order's page shows them.
 * Phase 266: the reference's item-level cost center and GL code, from the order's lines (any line).
 */
export const PURCHASE_CRITERIA: FieldCatalogue = {
  title: { kind: "text", label: "Name", path: ["title"], nullable: false },
  number: amount("PO number", "number", true),
  status: { kind: "choice", label: "Status", column: "status", options: PURCHASE_STATUSES.map((s) => ({ value: s, label: PURCHASE_STATUS_LABEL[s].label })) },
  vendorId: ref("Vendor", "vendorId", "vendor"),
  requestedBy: { kind: "text", label: "Requested by", path: ["requestedBy", "name"], nullable: false },
  owner: { kind: "text", label: "Owner", path: ["owner", "name"] },
  approvedBy: { kind: "text", label: "Approved by", path: ["approvedBy", "name"] },
  costCenterId: ref("Cost center", "costCenterId", "costCenter"),
  glCodeId: ref("GL code", "glCodeId", "glCode"),
  itemCostCenterId: { kind: "ref", label: "Item cost center", column: "costCenterId", source: "costCenter", many: "lines", fallback: "costCenterId" },
  itemGlCodeId: { kind: "ref", label: "Item GL code", column: "glCodeId", source: "glCode", many: "lines", fallback: "glCodeId" },
  siteId: ref("Site", "siteId", "site"),
  currency: ref("Currency", "currency", "currency"),
  discountPercent: amount("Discount rate", "discountPercent"),
  shippingCost: amount("Shipping cost", "shippingCost"),
  salesTaxPercent: amount("Sales tax rate", "salesTaxPercent"),
  additionalTaxPercent: amount("Additional tax rate", "additionalTaxPercent"),
  costAdjustment: amount("Cost adjustment", "costAdjustment"),
  subTotal: worked("Sub total", "purchase.subTotal"),
  discount: worked("Discount", "purchase.discount"),
  net: worked("Total (net)", "purchase.net"),
  salesTax: worked("Sales tax", "purchase.salesTax"),
  additionalTax: worked("Additional tax", "purchase.additionalTax"),
  total: worked("Total cost", "purchase.total"),
  shippingAddress: text("Shipping address", "shippingAddress"),
  billingAddress: text("Billing address", "billingAddress"),
  terms: text("Terms", "terms"),
  place: text("Place", "place"),
  signingAuthority: text("Signing authority", "signingAuthority"),
  notes: text("Notes", "notes"),
  requiredBy: date("Required by", "requiredBy"),
  expectedAt: date("Expected date", "expectedAt"),
  orderedAt: date("Ordered date", "orderedAt"),
  closedAt: date("Closed date", "closedAt"),
  createdAt: date("Created date", "createdAt", false),
  updatedAt: date("Updated date", "updatedAt", false),
};

const CATALOGUES: Record<ViewModule, FieldCatalogue> = { changes: CHANGE_CRITERIA, releases: RELEASE_CRITERIA, problems: PROBLEM_CRITERIA, projects: PROJECT_CRITERIA, purchases: PURCHASE_CRITERIA };
export const catalogueOf = (module: ViewModule) => CATALOGUES[module];

/** The RecordField module of each list's additional fields. */
export const RECORD_FIELD_MODULE = { changes: "CHANGE", releases: "RELEASE", problems: "PROBLEM", projects: "PROJECT", purchases: "PURCHASE" } as const satisfies Record<ViewModule, string>;

/** What the builder needs of a column (no filter functions, so it can go to the browser). */
export type BuilderField = { key: string; label: string; kind: CriteriaField["kind"] | "custom"; nullable?: boolean; options?: Option[]; customKind?: CustomKind; integer?: boolean };
