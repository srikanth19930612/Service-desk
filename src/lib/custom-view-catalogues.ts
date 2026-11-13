// The change and release lists' custom view columns (the reference's "New custom view" columns
// that have something behind them here). No database: the filters and tests use them as they are.
import { APPROVED_CHANGE } from "@/lib/changes/list";
import { CHANGE_STAGES } from "@/lib/changes/stages";
import type { CriteriaField, CustomKind, FieldCatalogue, Option } from "@/lib/record-criteria";
import { RELEASE_STAGES } from "@/lib/releases/stages";

export type ViewModule = "changes" | "releases";
export const isViewModule = (v: unknown): v is ViewModule => v === "changes" || v === "releases";

const ref = (label: string, column: string, source: string, nullable = true): CriteriaField => ({ kind: "ref", label, column, source, nullable });
const date = (label: string, column: string, nullable = true): CriteriaField => ({ kind: "date", label, column, nullable });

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
};

export const catalogueOf = (module: ViewModule) => (module === "changes" ? CHANGE_CRITERIA : RELEASE_CRITERIA);

/** What the builder needs of a column (no filter functions, so it can go to the browser). */
export type BuilderField = { key: string; label: string; kind: CriteriaField["kind"] | "custom"; nullable?: boolean; options?: Option[]; customKind?: CustomKind };
