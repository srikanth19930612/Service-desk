// Registry for simple admin-managed lists (name, description, colour, flags...).
// One generic admin UI (/admin/lookups/[kind]) serves every entry here.
import * as z from "zod";
import { db } from "@/lib/db";
import { zCheckbox, zOptionalText, zText } from "@/lib/form";

export type LookupField =
  | { name: string; label: string; type: "text" | "textarea" | "color"; required?: boolean; hint?: string }
  | { name: string; label: string; type: "number"; hint?: string; min?: number }
  | { name: string; label: string; type: "checkbox"; hint?: string }
  | { name: string; label: string; type: "select"; options: { value: string; label: string }[]; hint?: string }
  /** Optional reference to another table; options are loaded when the page renders. */
  | { name: string; label: string; type: "ref"; load: () => Promise<{ value: string; label: string }[]>; hint?: string };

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
  delegate: () => LookupDelegate;
  orderBy: unknown;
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
    columns: ["name", ...extra.map((f) => f.name), "description", "isActive"],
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
  statuses: helpdeskList("Statuses", "status", "Request states. Statuses that stop the timer pause the SLA clock.", db.status, [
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
      load: async () => (await db.changeWorkflow.findMany({ where: { isActive: true }, orderBy: { name: "asc" } })).map((w) => ({ value: w.id, label: w.name })),
    },
    { name: "isEmergency", label: "Emergency", type: "checkbox", hint: "Emergency changes are never blocked by freeze windows." },
  ]),
  "change-risks": helpdeskList("Change risks", "risk", "How likely a change is to cause disruption.", db.changeRisk, [color]),
  "change-reasons": helpdeskList("Reasons for change", "reason", "Why a change is needed.", db.changeReason),
  "change-closure-codes": helpdeskList("Change closure codes", "closure code", "How a change ended.", db.changeClosureCode),
  "release-closure-codes": helpdeskList("Release closure codes", "closure code", "How a release ended.", db.releaseClosureCode),
  "worklog-types": helpdeskList("Worklog types", "worklog type", "Kinds of time logged on requests.", db.worklogType),
};

LOOKUPS["service-categories"] = {
  title: "Service categories",
  singular: "service category",
  description: "Groups of service request templates shown in the portal catalog.",
  area: "admin.templates",
  fields: [
    ...nameDesc,
    sortOrder,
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
        { value: "RATING", label: "Rating 1 to 5" },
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
export const PROTECTED_LOOKUPS = new Set(["statuses", "modes"]);

/** Builds a zod schema for a lookup's form fields. */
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
        shape[f.name] = z
          .string()
          .optional()
          .transform((v) => v || null);
        break;
    }
  }
  return z.object(shape);
}

export const lookupFieldHelpers = { nameDesc, sortOrder, color };
