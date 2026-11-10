// Registry for simple admin-managed lists (name, description, colour, flags...).
// One generic admin UI (/admin/lookups/[kind]) serves every entry here.
import * as z from "zod";
import { CATEGORY_ICONS } from "@/lib/category-icons";
import { db } from "@/lib/db";
import { zCheckbox, zOptionalText, zText } from "@/lib/form";
import type { RecordFieldModule } from "@/generated/prisma/client";

export type LookupField =
  | { name: string; label: string; type: "text" | "textarea" | "color"; required?: boolean; hint?: string }
  | { name: string; label: string; type: "number"; hint?: string; min?: number }
  | { name: string; label: string; type: "checkbox"; hint?: string }
  | { name: string; label: string; type: "select"; options: { value: string; label: string }[]; hint?: string }
  /** Optional reference to another table; options are loaded when the page renders. */
  | { name: string; label: string; type: "ref"; load: () => Promise<{ value: string; label: string }[]>; hint?: string; required?: boolean }
  /** Non-negative amount with two decimals, stored as a decimal. */
  | { name: string; label: string; type: "money"; hint?: string };

type Row = { id: string; [key: string]: unknown };

/** Minimal surface of a Prisma model delegate used by the generic lookup screens. */
export type LookupDelegate = {
  findMany(args: { orderBy: unknown }): Promise<Row[]>;
  findUnique(args: { where: { id: string } }): Promise<Row | null>;
  create(args: { data: Record<string, unknown> }): Promise<Row>;
  update(args: { where: { id: string }; data: Record<string, unknown> }): Promise<Row>;
  delete(args: { where: { id: string } }): Promise<Row>;
};

export type LookupConfig = {
  title: string;
  singular: string;
  description: string;
  /** Permission area required to manage this list. */
  area: string;
  fields: LookupField[];
  /** Columns shown in the list (field names). */
  columns: string[];
  /** A select field the list is grouped by ("Type : In progress"); its column is left out. */
  groupBy?: string;
  delegate: () => LookupDelegate;
  orderBy: unknown;
  /** Extra checks before saving (id is null for a new row): field name -> message. */
  validate?: (data: Record<string, unknown>, id?: string | null) => Promise<Record<string, string> | null>;
  /** The list's rows carry additional fields (Setup > Additional fields) of this module, in `customFields`. */
  recordModule?: RecordFieldModule;
};

const nameDesc: LookupField[] = [
  { name: "name", label: "Name", type: "text", required: true },
  { name: "description", label: "Description", type: "textarea" },
];
const sortOrder: LookupField = { name: "sortOrder", label: "Sort order", type: "number", min: 0 };
const color: LookupField = { name: "color", label: "Colour", type: "color" };

const d = (delegate: unknown) => () => delegate as LookupDelegate;

const active: LookupField = { name: "isActive", label: "Active", type: "checkbox", hint: "Inactive values stay on old requests but cannot be picked." };

/** A helpdesk list with name, description, active flag and sort order. */
function helpdeskList(title: string, singular: string, description: string, delegate: unknown, extra: LookupField[] = []): LookupConfig {
  return {
    title,
    singular,
    description,
    area: "admin.helpdesk",
    fields: [...nameDesc, ...extra, sortOrder, active],
    columns: ["name", "description", ...extra.map((f) => f.name), "isActive"],
    delegate: d(delegate),
    orderBy: [{ sortOrder: "asc" }, { name: "asc" }],
  };
}

export const LOOKUPS: Record<string, LookupConfig> = {
  regions: {
    title: "Regions",
    singular: "region",
    description: "Group sites into geographic regions.",
    area: "admin.organization",
    fields: nameDesc,
    columns: ["name", "description"],
    delegate: d(db.region),
    orderBy: { name: "asc" },
  },
  statuses: {
    ...helpdeskList("Statuses", "status", "Request states. Statuses that stop the timer pause the SLA clock.", db.status, [
      color,
      {
        name: "statusType",
        label: "Type",
        type: "select",
        options: [
          { value: "IN_PROGRESS", label: "In progress" },
          { value: "COMPLETED", label: "Completed" },
        ],
      },
      { name: "stopTimer", label: "Stop SLA timer", type: "checkbox", hint: "Pause the SLA clock while a request has this status." },
    ]),
    groupBy: "statusType",
  },
  priorities: helpdeskList("Priorities", "priority", "How quickly a request needs attention.", db.priority, [color]),
  impacts: helpdeskList("Impact", "impact", "How widely a problem is felt. Used in the priority matrix.", db.impact),
  urgencies: helpdeskList("Urgency", "urgency", "How soon it must be fixed. Used in the priority matrix.", db.urgency),
  levels: helpdeskList("Levels", "level", "Support tiers.", db.level),
  modes: helpdeskList("Modes", "mode", "Channels requests arrive through.", db.mode),
  "request-types": helpdeskList("Request types", "request type", "Classify requests, e.g. incident or information.", db.requestType),
  "closure-codes": helpdeskList("Closure codes", "closure code", "Why a request was closed.", db.closureCode),
  "task-types": helpdeskList("Task types", "task type", "Kinds of task added to requests.", db.taskType),
  "problem-closure-codes": helpdeskList("Problem closure codes", "closure code", "Why a problem was closed.", db.problemClosureCode),
  "change-types": helpdeskList("Change types", "change type", "Kinds of change; each can start a default workflow.", db.changeType, [
    color,
    {
      name: "workflowId",
      label: "Default workflow",
      type: "ref",
      // Only workflows with CAB evaluation: skipping CAB takes a pre-approved change template
      // or a change approver, never just the choice of a change type.
      load: async () =>
        (await db.changeWorkflow.findMany({ where: { isActive: true, stages: { has: "cab" } }, orderBy: { name: "asc" } })).map((w) => ({ value: w.id, label: w.name })),
    },
    { name: "isEmergency", label: "Emergency", type: "checkbox", hint: "Emergency changes are never blocked by freeze windows." },
  ]),
  "change-risks": helpdeskList("Change risks", "risk", "How likely a change is to cause disruption.", db.changeRisk, [color]),
  "change-reasons": helpdeskList("Reasons for change", "reason", "Why a change is needed.", db.changeReason),
  "change-closure-codes": helpdeskList("Change closure codes", "closure code", "How a change ended.", db.changeClosureCode),
  "release-closure-codes": helpdeskList("Release closure codes", "closure code", "How a release ended.", db.releaseClosureCode),
  "release-types": helpdeskList("Release types", "release type", "Kinds of release, such as major, minor or emergency; the colour marks them on the release calendar.", db.releaseType, [color]),
  "downtime-types": helpdeskList("Downtime types", "downtime type", "Kinds of outage a change causes, such as a full outage, a partial one or none.", db.downtimeType),
  "worklog-types": helpdeskList("Worklog types", "worklog type", "Kinds of time logged on requests.", db.worklogType),
  "unavailability-types": {
    ...helpdeskList("Unavailability types", "unavailability type", "Kinds of technician leave, such as holiday, sick leave or training.", db.unavailabilityType, [
      color,
      { name: "isLeave", label: "Counts as leave", type: "checkbox", hint: "Off for absences that are not leave, such as a meeting or being away from the desk." },
    ]),
    area: "admin.automation",
  },
};

LOOKUPS["change-types"].validate = async (data) => {
  const id = typeof data.workflowId === "string" ? data.workflowId : null;
  if (!id) return null;
  const wf = await db.changeWorkflow.findUnique({ where: { id }, select: { stages: true, isActive: true } });
  if (!wf?.isActive) return { workflowId: "Choose an active workflow." };
  return wf.stages.includes("cab") ? null : { workflowId: "A change type's default workflow must include CAB evaluation. Use a pre-approved change template for standard changes." };
};

LOOKUPS["announcement-types"] = {
  ...helpdeskList("Announcement types", "announcement type", "Kinds of announcement, such as outage, planned maintenance or news, shown as a label.", db.announcementType, [color]),
  area: "admin.portal",
};

LOOKUPS["solution-templates"] = {
  title: "Solution templates",
  singular: "solution template",
  description: "Starting points for new solutions: a title, an outline of the text and a topic.",
  area: "admin.portal",
  fields: [
    { name: "name", label: "Name", type: "text", required: true },
    { name: "title", label: "Title of new solutions", type: "text" },
    { name: "content", label: "Outline", type: "textarea", hint: "For example the headings Symptoms, Cause and Fix." },
    { name: "topicId", label: "Topic", type: "ref", load: async () => (await db.solutionTopic.findMany({ orderBy: { name: "asc" }, select: { id: true, name: true } })).map((t) => ({ value: t.id, label: t.name })) },
    active,
  ],
  columns: ["name", "title", "isActive"],
  delegate: d(db.solutionTemplate),
  orderBy: { name: "asc" },
};

LOOKUPS["project-types"] = {
  ...helpdeskList("Project types", "project type", "Kinds of project, such as infrastructure, rollout or upgrade.", db.projectType, [color]),
  area: "admin.assets",
};

LOOKUPS["project-statuses"] = {
  ...helpdeskList(
    "Project statuses",
    "project status",
    "Where a project stands. Completed statuses close a project; Open means not started, and Canceled closes it without an actual end date. Built-in statuses can be renamed but not deleted.",
    db.projectStatus,
    [
      color,
      {
        name: "statusType",
        label: "Type",
        type: "select",
        options: [
          { value: "PENDING", label: "Pending" },
          { value: "COMPLETED", label: "Completed" },
        ],
      },
    ],
  ),
  area: "admin.assets",
  groupBy: "statusType",
  validate: async (data, id): Promise<Record<string, string> | null> => {
    const row = id ? await db.projectStatus.findUnique({ where: { id }, select: { systemKey: true } }) : null;
    if (row?.systemKey === "open" && data.statusType !== "PENDING") return { statusType: "Open is where projects start; it stays Pending." };
    if (row?.systemKey === "canceled" && data.statusType !== "COMPLETED") return { statusType: "Canceled closes a project; it stays Completed." };
    if (id && data.isActive === false) {
      const others = await db.projectStatus.count({ where: { id: { not: id }, isActive: true, statusType: "PENDING" } });
      if (!others) return { isActive: "Keep at least one active Pending status." };
    }
    return null;
  },
};

LOOKUPS["announcement-templates"] = {
  title: "Announcement templates",
  singular: "announcement template",
  description: "Starting points for announcements: a title, a message and a type.",
  area: "admin.portal",
  fields: [
    { name: "name", label: "Name", type: "text", required: true },
    { name: "title", label: "Title", type: "text" },
    { name: "body", label: "Message", type: "textarea" },
    { name: "typeId", label: "Type", type: "ref", load: async () => (await db.announcementType.findMany({ where: { isActive: true }, orderBy: { name: "asc" }, select: { id: true, name: true } })).map((t) => ({ value: t.id, label: t.name })) },
    active,
  ],
  columns: ["name", "title", "isActive"],
  delegate: d(db.announcementTemplate),
  orderBy: { name: "asc" },
};

LOOKUPS["service-categories"] = {
  title: "Service categories",
  singular: "service category",
  description: "Groups of service request templates shown in the portal catalog.",
  area: "admin.templates",
  fields: [
    ...nameDesc,
    sortOrder,
    { name: "icon", label: "Icon", type: "select", options: CATEGORY_ICONS },
    { name: "isActive", label: "Active", type: "checkbox" },
  ],
  columns: ["name", "description", "isActive"],
  delegate: d(db.serviceCategory),
  orderBy: [{ sortOrder: "asc" }, { name: "asc" }],
};

LOOKUPS["survey-questions"] = {
  title: "Survey questions",
  singular: "survey question",
  description: "Questions in the satisfaction survey emailed when a request is completed.",
  area: "admin.portal",
  fields: [
    { name: "text", label: "Question", type: "text", required: true },
    {
      name: "type",
      label: "Answer type",
      type: "select",
      options: [
        { value: "RATING", label: "Rating (satisfaction levels)" },
        { value: "YES_NO", label: "Yes / No" },
        { value: "TEXT", label: "Free text" },
      ],
    },
    sortOrder,
    { name: "isActive", label: "Active", type: "checkbox" },
  ],
  columns: ["text", "type", "isActive"],
  delegate: d(db.surveyQuestion),
  orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }],
};

/** Lookups whose rows have a systemKey that code depends on: those rows cannot be deleted. */
export const PROTECTED_LOOKUPS = new Set(["statuses", "modes", "asset-states", "ci-states", "project-statuses"]);

/** Builds a zod schema for a lookup's form fields. */
/** An asset-management list (admin.assets). */
function assetList(title: string, singular: string, description: string, delegate: unknown, extra: LookupField[] = [], columns?: string[]): LookupConfig {
  return {
    title,
    singular,
    description,
    area: "admin.assets",
    fields: [...nameDesc, ...extra, { name: "isActive", label: "Active", type: "checkbox" }],
    columns: columns ?? ["name", ...extra.map((f) => f.name), "isActive"],
    delegate: d(delegate),
    orderBy: { name: "asc" },
  };
}

const named = (rows: { id: string; name: string }[]) => rows.map((r) => ({ value: r.id, label: r.name }));

LOOKUPS["product-types"] = assetList("Product types", "product type", "Kinds of things you track, such as laptops or monitors.", db.productType, [
  {
    name: "kind",
    label: "Kind",
    type: "select",
    options: [
      { value: "IT", label: "IT hardware" },
      { value: "NON_IT", label: "Non-IT" },
      { value: "COMPONENT", label: "Component (part of another asset)" },
    ],
  },
]);
LOOKUPS.products = assetList(
  "Products",
  "product",
  "Makes and models. Every asset is one of these.",
  db.product,
  [
    { name: "productTypeId", label: "Product type", type: "ref", required: true, load: async () => named(await db.productType.findMany({ where: { isActive: true }, orderBy: { name: "asc" } })) },
    { name: "manufacturerId", label: "Manufacturer", type: "ref", load: async () => named(await db.manufacturer.findMany({ where: { isActive: true }, orderBy: { name: "asc" } })) },
    { name: "partNumber", label: "Part number", type: "text" },
    { name: "cost", label: "Typical cost", type: "money" },
  ],
  ["name", "productTypeId", "manufacturerId", "isActive"],
);
LOOKUPS.vendors = assetList(
  "Vendors",
  "vendor",
  "Suppliers of hardware, software and support.",
  db.vendor,
  [
    { name: "contactName", label: "Contact", type: "text" },
    { name: "email", label: "Email", type: "text" },
    { name: "phone", label: "Phone", type: "text" },
    { name: "website", label: "Website", type: "text" },
  ],
  ["name", "contactName", "email", "isActive"],
);
LOOKUPS.vendors.recordModule = "VENDOR";
LOOKUPS["asset-states"] = {
  ...assetList("Asset states", "state", "Life-cycle states. Built-in states can be renamed but not deleted.", db.assetState, [color]),
  fields: [...nameDesc, color, sortOrder, { name: "isActive", label: "Active", type: "checkbox" }],
  orderBy: [{ sortOrder: "asc" }, { name: "asc" }],
};
LOOKUPS["ci-states"] = {
  ...assetList("CI states", "CI state", "Whether a CI is in service. End-of-life CIs keep their history and links but cannot be linked again. Built-in states can be renamed but not deleted.", db.ciState),
  fields: [
    ...nameDesc,
    {
      name: "type",
      label: "Type",
      type: "select",
      options: [
        { value: "ACTIVE", label: "Active" },
        { value: "END_OF_LIFE", label: "End of life" },
      ],
    },
    color,
    sortOrder,
    { name: "isActive", label: "Active", type: "checkbox", hint: "Inactive states stay on the CIs that have them but cannot be picked." },
  ],
  columns: ["name", "description", "color", "isActive"],
  groupBy: "type",
  orderBy: [{ type: "asc" }, { sortOrder: "asc" }, { name: "asc" }],
  // New CIs need an in-service state to start in.
  validate: async (data, id) => {
    if (!id || (data.isActive !== false && data.type === "ACTIVE")) return null;
    const others = await db.ciState.count({ where: { id: { not: id }, isActive: true, type: "ACTIVE" } });
    return others ? null : { type: "Keep at least one active state of type Active." };
  },
};
LOOKUPS.manufacturers = assetList("Manufacturers", "manufacturer", "Makers of the hardware and publishers of the software you track; picked on products and software titles.", db.manufacturer);
LOOKUPS["software-categories"] = assetList("Software categories", "software category", "What a software title is for, such as an office suite, a database or security.", db.softwareCategory);
LOOKUPS.software = assetList("Software", "software title", "Software you track for licences and installations.", db.software, [
  { name: "manufacturerId", label: "Manufacturer", type: "ref", load: async () => named(await db.manufacturer.findMany({ where: { isActive: true }, orderBy: { name: "asc" } })) },
  {
    name: "type",
    label: "Type",
    type: "select",
    options: [
      { value: "LICENSED", label: "Managed (needs a licence)" },
      { value: "FREEWARE", label: "Freeware (free to use)" },
      { value: "PROHIBITED", label: "Prohibited (not allowed)" },
    ],
    hint: "Managed titles count seats; prohibited ones are flagged when installed.",
  },
  { name: "categoryId", label: "Category", type: "ref", load: async () => named(await db.softwareCategory.findMany({ where: { isActive: true }, orderBy: { name: "asc" } })) },
]);
LOOKUPS["ci-types"] = assetList("CI types", "CI type", "Kinds of configuration items, as a tree.", db.ciType, [
  { name: "parentId", label: "Parent type", type: "ref", load: async () => named(await db.ciType.findMany({ orderBy: { name: "asc" } })) },
]);
LOOKUPS["contract-types"] = assetList("Contract types", "contract type", "Kinds of vendor contract, such as support or lease.", db.contractType);
LOOKUPS["cost-centers"] = assetList("Cost centres", "cost centre", "Who pays for a purchase.", db.costCenter);
LOOKUPS["gl-codes"] = assetList("GL codes", "GL code", "General ledger accounts for purchases.", db.glCode);
LOOKUPS["relationship-types"] = assetList(
  "Relationship types",
  "relationship type",
  "How configuration items relate. The name reads from the source, the inverse from the target.",
  db.relationshipType,
  [
    { name: "inverseName", label: "Inverse name", type: "text", required: true, hint: "How it reads from the other end, such as \"hosts\" for \"runs on\"." },
    {
      name: "impactsSource",
      label: "Trouble with the target affects the source",
      type: "checkbox",
      hint: "On for dependencies (an app that runs on a server is hit when the server fails).",
    },
  ],
  ["name", "inverseName", "impactsSource", "isActive"],
);

LOOKUPS["license-types"] = {
  title: "Software licence types",
  singular: "licence type",
  description: "Kinds of software licence, optionally for one manufacturer. A licence's type decides how its installations are counted.",
  area: "admin.assets",
  fields: [
    { name: "name", label: "Name", type: "text", required: true },
    { name: "manufacturerId", label: "Manufacturer", type: "ref", load: async () => named(await db.manufacturer.findMany({ where: { isActive: true }, orderBy: { name: "asc" } })), hint: "Leave empty for a type any manufacturer's software can use." },
    {
      name: "trackBy",
      label: "Track by",
      type: "select",
      options: [
        { value: "COMPUTER", label: "Computer (installations)" },
        { value: "USER", label: "User" },
        { value: "CAL", label: "Client access licence" },
      ],
    },
    {
      name: "installations",
      label: "Installations allowed",
      type: "select",
      options: [
        { value: "SINGLE", label: "Single installation" },
        { value: "VOLUME", label: "Volume (a set number)" },
        { value: "UNLIMITED", label: "Unlimited" },
        { value: "OEM", label: "OEM (tied to the hardware)" },
      ],
    },
    { name: "isPerpetual", label: "Perpetual", type: "checkbox", hint: "Never expires; subscriptions do." },
    { name: "isFree", label: "Free licence", type: "checkbox" },
    sortOrder,
    { name: "isActive", label: "Active", type: "checkbox" },
  ],
  columns: ["name", "manufacturerId", "trackBy", "installations", "isPerpetual", "isActive"],
  delegate: d(db.softwareLicenseType),
  orderBy: [{ sortOrder: "asc" }, { name: "asc" }],
};
// A unique index treats a missing manufacturer as different every time, so names without a
// manufacturer are checked here.
LOOKUPS["license-types"].validate = async (data, id) => {
  const name = typeof data.name === "string" ? data.name.trim() : "";
  const manufacturerId = typeof data.manufacturerId === "string" && data.manufacturerId ? data.manufacturerId : null;
  const clash = await db.softwareLicenseType.findFirst({ where: { name: { equals: name, mode: "insensitive" }, manufacturerId, ...(id ? { NOT: { id } } : {}) }, select: { id: true } });
  return clash ? { name: manufacturerId ? "This manufacturer already has a licence type with that name." : "A licence type with that name already exists." } : null;
};
LOOKUPS["service-types"] = assetList("Service types", "service type", "Kinds of service bought on purchase orders, such as labour, training or maintenance.", db.serviceType);
LOOKUPS.services = assetList(
  "Services",
  "service",
  "Services that can be ordered on a purchase order line instead of a product.",
  db.service,
  [
    { name: "serviceTypeId", label: "Service type", type: "ref", load: async () => named(await db.serviceType.findMany({ where: { isActive: true }, orderBy: { name: "asc" } })) },
    { name: "partNumber", label: "Part number", type: "text" },
    { name: "glCodeId", label: "GL code", type: "ref", load: async () => named(await db.glCode.findMany({ where: { isActive: true }, orderBy: { name: "asc" } })) },
    { name: "cost", label: "Cost", type: "money" },
  ],
  ["name", "serviceTypeId", "cost", "isActive"],
);

export function lookupSchema(config: LookupConfig) {
  const shape: Record<string, z.ZodType> = {};
  for (const f of config.fields) {
    switch (f.type) {
      case "text":
      case "textarea":
        shape[f.name] = "required" in f && f.required ? zText(f.type === "text" ? 200 : 2000) : zOptionalText();
        break;
      case "color":
        shape[f.name] = z
          .string()
          .regex(/^#[0-9a-fA-F]{6}$/, { error: "Use a hex colour like #4f46e5." })
          .optional()
          .transform((v) => v ?? null);
        break;
      case "number":
        shape[f.name] = z.coerce.number().int().min(f.min ?? 0).default(0);
        break;
      case "checkbox":
        shape[f.name] = zCheckbox;
        break;
      case "select":
        shape[f.name] = z.enum(f.options.map((o) => o.value) as [string, ...string[]]);
        break;
      case "ref":
        shape[f.name] = f.required
          ? z.string({ error: "Choose one." }).min(1, { error: "Choose one." })
          : z
              .string()
              .optional()
              .transform((v) => v || null);
        break;
      case "money":
        shape[f.name] = z
          .string()
          .optional()
          .transform((v, ctx) => {
            if (!v?.trim()) return null;
            const n = Number(v);
            if (!Number.isFinite(n) || n < 0) {
              ctx.addIssue({ code: "custom", message: "Enter an amount such as 1250.00." });
              return z.NEVER;
            }
            return n.toFixed(2);
          });
        break;
    }
  }
  return z.object(shape);
}

export const lookupFieldHelpers = { nameDesc, sortOrder, color };
