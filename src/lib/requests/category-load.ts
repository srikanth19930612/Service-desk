// Phase 490: loads a list of request choices (categories, sub categories, items, makes, and if asked
// the impacts, urgencies and their priorities) from a CSV file, and sets up the portal's form for
// them. Safe to run again: a value that is there already, on or switched off, is left as it is;
// nothing is renamed, switched on again or deleted. Used by scripts/load-request-choices.ts.
import type { Prisma } from "@/generated/prisma/client";
import { csvRecords } from "@/lib/assets/csv";
import { audit } from "@/lib/audit";
import { db } from "@/lib/db";
import { withLabels } from "./category-admin";
import { parseCategoryChoices } from "./category-choices";
import { parseOptions, type CustomFieldType, type CustomOption } from "./custom-fields";
import { parseRequesterLayout, type RequesterLayout } from "./form-layout";

type Tx = Prisma.TransactionClient;
type Kind = "INCIDENT" | "SERVICE_REQUEST";

export const LISTS = ["incident", "service", "make", "impact", "urgency", "priority"] as const;
export type ListName = (typeof LISTS)[number];
export type ChoiceRow = { list: ListName; category: string; subCategory: string; value: string };

const MAX_ROWS = 5000;
const same = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

/**
 * The file: a header line, then list, category, sub category, value.
 *  incident / service: an item (value) of a sub category, offered on that kind of request
 *  make: a choice of the Make / OEM field for a category (no sub category)
 *  impact / urgency: a value on its own
 *  priority: the impact in "category", the urgency in "sub category" and the priority they give in "value"
 */
export function readChoiceFile(text: string): { rows: ChoiceRow[]; problems: string[] } {
  const { headers, records } = csvRecords(text, MAX_ROWS);
  const problems: string[] = [];
  const need = ["list", "category", "subcategory", "value"].filter((h) => !headers.includes(h));
  if (need.length) return { rows: [], problems: [`The first line must name the columns list, category, sub category and value. Missing: ${need.join(", ")}.`] };
  const rows: ChoiceRow[] = [];
  records.forEach((r, i) => {
    const line = i + 2;
    const list = LISTS.find((l) => l === r.list.toLowerCase());
    if (!list) return void problems.push(`Line ${line}: "${r.list}" is not one of ${LISTS.join(", ")}.`);
    const row = { list, category: r.category, subCategory: r.subcategory, value: r.value };
    if (!row.value) return void problems.push(`Line ${line}: no value.`);
    if ([row.category, row.subCategory, row.value].some((v) => v.length > 120)) return void problems.push(`Line ${line}: a name longer than 120 characters.`);
    if (list !== "impact" && list !== "urgency" && !row.category) return void problems.push(`Line ${line}: no category.`);
    if ((list === "incident" || list === "service" || list === "priority") && !row.subCategory) return void problems.push(`Line ${line}: no sub category.`);
    rows.push(row);
  });
  return { rows, problems };
}

/** The additional fields the requester's form asks for besides the desk's own. The make's choices follow the category. */
export const MAKE_KEY = "make_oem";
type NewField = { key: string; label: string; type: CustomFieldType; helpText?: string; pii?: boolean };
export const FORM_FIELDS: NewField[] = [
  { key: MAKE_KEY, label: "Make / OEM", type: "SELECT" },
  { key: "asset_serial", label: "Asset ID / serial number", type: "TEXT", helpText: "On the equipment's label, if you can find it." },
  { key: "exact_location", label: "Exact location", type: "TEXT", helpText: "Building, floor, gate or zone." },
  { key: "unlisted_site", label: "Site name and city, if not listed", type: "TEXT", helpText: "Only when your site is not in the Site list." },
  { key: "contact_mobile", label: "Mobile number", type: "TEXT", helpText: "Where we can reach you about this request.", pii: true },
  { key: "preferred_date", label: "Preferred service date", type: "DATE", helpText: "Your preference; it does not confirm a visit." },
];

/** The portal form for these fields, for one kind of request. */
export function requesterForm(kind: Kind): RequesterLayout {
  return parseRequesterLayout({
    sections: [
      {
        title: kind === "INCIDENT" ? "What is the problem with?" : "What do you need?",
        left: ["requestFor", "editor", "categoryId", "subCategoryId", "itemId"],
        right: [`cf.${MAKE_KEY}`, "cf.asset_serial", ...(kind === "SERVICE_REQUEST" ? ["cf.preferred_date"] : [])],
      },
      { title: "Details", left: ["subject", "description", "attachments"], right: [] },
      { title: "Where, and how to reach you", left: ["siteId", "cf.unlisted_site"], right: ["cf.exact_location", "cf.contact_mobile"] },
      { title: "How serious is it?", left: ["impactId"], right: ["urgencyId"] },
      { title: "", left: ["additional", "questions"], right: [] },
      { title: "", left: ["createdAt", "resolutionDueAt", "responseDueAt"], right: ["firstRespondedAt", "completedAt"] },
    ],
    readOnly: [],
    required: ["categoryId", "subCategoryId", "itemId", "description", "cf.contact_mobile", "impactId", "urgencyId"],
  })!;
}

export type LoadOptions = {
  /** Set up the additional fields and the default templates' portal forms. */
  form?: boolean;
  /** Also load the impact, urgency and priority rows. */
  impactUrgency?: boolean;
  /** Switch off the values of the lists loaded that the file does not have. */
  switchOffOthers?: boolean;
  /** false (the default): work out what would change, and change nothing. */
  apply?: boolean;
};
export type LoadReport = {
  added: Record<string, number>;
  /** Values the file has that were there already. */
  kept: number;
  switchedOff: Record<string, string[]>;
  /** What was left alone and why, for a person to read. */
  notes: string[];
};

class DryRun extends Error {}

/** Loads the rows in one transaction. A run without `apply` does the same work and takes it back, so its report is what would happen. */
export async function loadChoices(rows: ChoiceRow[], options: LoadOptions = {}): Promise<LoadReport> {
  const report: LoadReport = { added: {}, kept: 0, switchedOff: {}, notes: [] };
  try {
    await db.$transaction(
      async (tx) => {
        // One load at a time: a second waits here and then finds everything there.
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(490, 1)`;
        const categories = await loadCategories(tx, rows, options, report);
        await loadMakes(tx, rows, categories, options, report);
        if (options.impactUrgency) await loadImpactUrgency(tx, rows, options, report);
        else if (rows.some((r) => r.list === "impact" || r.list === "urgency" || r.list === "priority")) report.notes.push("The file's impact, urgency and priority rows were not loaded: they need --impact-urgency.");
        if (options.form) await setUpForms(tx, report);
        if (!options.apply) throw new DryRun();
        if (Object.values(report.added).some(Boolean) || Object.keys(report.switchedOff).length) {
          await audit({ actorType: "system", action: "import", entityType: "Category", entityId: "request-choices", changes: { via: "server script", added: report.added, switchedOff: report.switchedOff } }, tx);
        }
      },
      { timeout: 300_000, maxWait: 30_000 },
    );
  } catch (err) {
    if (!(err instanceof DryRun)) throw err;
  }
  return report;
}

const count = (report: LoadReport, what: string, n = 1) => {
  report.added[what] = (report.added[what] ?? 0) + n;
};

type Named = { id: string; name: string; isActive: boolean; sortOrder: number };

/** Finds each name among the rows there are, or makes it after the last; returns the rows of the names, in the names' order. */
async function ensure<T extends Named>(names: string[], there: T[], create: (name: string, sortOrder: number) => Promise<T>, what: string, report: LoadReport, where = ""): Promise<Map<string, T>> {
  const out = new Map<string, T>();
  let order = Math.max(0, ...there.map((t) => t.sortOrder));
  for (const name of names) {
    const found = there.find((t) => t.name === name) ?? there.find((t) => same(t.name, name));
    if (found) {
      report.kept++;
      if (!found.isActive) report.notes.push(`${what[0].toUpperCase()}${what.slice(1)} "${found.name}"${where} is switched off and stays so.`);
    } else count(report, what);
    out.set(name.toLowerCase(), found ?? (await create(name, ++order)));
  }
  return out;
}

const unique = (names: string[]) => names.filter((n, i) => names.findIndex((m) => same(m, n)) === i);

function others<T extends Named>(there: T[], kept: Map<string, T>) {
  const ids = new Set([...kept.values()].map((k) => k.id));
  return there.filter((t) => t.isActive && !ids.has(t.id));
}

async function loadCategories(tx: Tx, rows: ChoiceRow[], options: LoadOptions, report: LoadReport) {
  const tree = rows.filter((r) => r.list === "incident" || r.list === "service");
  const all: Named[] = await tx.category.findMany();
  const categories = await ensure(unique(tree.map((r) => r.category)), all, (name, sortOrder) => tx.category.create({ data: { name, sortOrder } }), "category", report);
  const off = async (what: string, list: Named[], where: string, run: (ids: string[]) => Promise<unknown>) => {
    if (!options.switchOffOthers || !list.length) return;
    await run(list.map((o) => o.id));
    (report.switchedOff[what] ??= []).push(...list.map((o) => `${o.name}${where}`));
  };
  if (tree.length) await off("category", others(all, categories), "", (ids) => tx.category.updateMany({ where: { id: { in: ids } }, data: { isActive: false } }));
  for (const category of categories.values()) {
    const mine = tree.filter((r) => categories.get(r.category.toLowerCase())?.id === category.id);
    const at = ` (${category.name})`;
    const subsThere: Named[] = await tx.subCategory.findMany({ where: { categoryId: category.id } });
    const subs = await ensure(unique(mine.map((r) => r.subCategory)), subsThere, (name, sortOrder) => tx.subCategory.create({ data: { name, sortOrder, categoryId: category.id } }), "sub category", report, at);
    await off("sub category", others(subsThere, subs), at, (ids) => tx.subCategory.updateMany({ where: { id: { in: ids } }, data: { isActive: false } }));
    for (const sub of subs.values()) {
      const items = mine.filter((r) => subs.get(r.subCategory.toLowerCase())?.id === sub.id);
      const kindOf = (name: string): Kind | null => {
        const lists = new Set(items.filter((r) => same(r.value, name)).map((r) => r.list));
        return lists.size > 1 ? null : lists.has("incident") ? "INCIDENT" : "SERVICE_REQUEST";
      };
      const itemsThere = await tx.item.findMany({ where: { subCategoryId: sub.id } });
      const where = ` (${category.name} > ${sub.name})`;
      const made = await ensure<(typeof itemsThere)[number]>(unique(items.map((r) => r.value)), itemsThere, (name, sortOrder) => tx.item.create({ data: { name, sortOrder, kind: kindOf(name), subCategoryId: sub.id } }), "item", report, where);
      for (const [name, item] of made) {
        const kind = kindOf(name);
        if (item.kind && item.kind !== kind) report.notes.push(`Item "${item.name}"${where} is offered on ${item.kind === "INCIDENT" ? "incidents" : "service requests"} only and stays so.`);
      }
      await off("item", others<Named>(itemsThere, made), where, (ids) => tx.item.updateMany({ where: { id: { in: ids } }, data: { isActive: false } }));
    }
  }
  return categories;
}

async function loadMakes(tx: Tx, rows: ChoiceRow[], categories: Map<string, Named>, options: LoadOptions, report: LoadReport) {
  const makes = rows.filter((r) => r.list === "make");
  if (!makes.length) return;
  let field = await tx.customField.findUnique({ where: { key: MAKE_KEY } });
  if (!field) {
    field = await createField(tx, FORM_FIELDS[0], 0);
    count(report, "additional field");
  }
  const choices = parseCategoryChoices(field.categoryChoices);
  if (!choices || field.type !== "SELECT" || !field.isActive) {
    report.notes.push(`The additional field "${field.label}" (${MAKE_KEY}) is switched off or its choices do not follow the category: no makes were loaded.`);
    return;
  }
  let all: CustomOption[] = parseOptions(field.options);
  for (const name of unique(makes.map((r) => r.category))) {
    const category = categories.get(name.toLowerCase()) ?? (await tx.category.findFirst({ where: { name: { equals: name, mode: "insensitive" } } }));
    if (!category) {
      report.notes.push(`Makes for "${name}": there is no such category.`);
      continue;
    }
    const labels = unique(makes.filter((r) => same(r.category, name)).map((r) => r.value));
    const before = Object.hasOwn(choices, category.id) ? choices[category.id] : null;
    // A category with a list of its own keeps it: only makes the field never had are added. One it had
    // and does not offer here was taken out in Setup.
    const known = (label: string) => all.find((o) => same(o.label, label));
    const fresh = before ? labels.filter((l) => !known(l)) : labels;
    const out = before ? labels.filter((l) => known(l) && !before.includes(known(l)!.key)) : [];
    if (out.length) report.notes.push(`Makes of ${category.name} taken out in Setup stay out: ${out.join(", ")}.`);
    const next = withLabels(all, fresh);
    if (next.error) throw new Error(`${category.name}: ${next.error}`);
    all = next.options;
    choices[category.id] = [...(before ?? []), ...next.keys];
    if (fresh.length) count(report, "make", next.keys.length);
    report.kept += labels.length - fresh.length - out.length;
  }
  await tx.customField.update({ where: { id: field.id }, data: { options: all as Prisma.InputJsonValue, categoryChoices: choices } });
}

async function loadImpactUrgency(tx: Tx, rows: ChoiceRow[], options: LoadOptions, report: LoadReport) {
  const values = (list: ListName) => unique(rows.filter((r) => r.list === list).map((r) => r.value));
  const [impactsThere, urgenciesThere, priorities] = [await tx.impact.findMany(), await tx.urgency.findMany(), await tx.priority.findMany()];
  const impacts = await ensure<Named>(values("impact"), impactsThere, (name, sortOrder) => tx.impact.create({ data: { name, sortOrder } }), "impact", report);
  const urgencies = await ensure<Named>(values("urgency"), urgenciesThere, (name, sortOrder) => tx.urgency.create({ data: { name, sortOrder } }), "urgency", report);
  if (options.switchOffOthers) {
    const oldImpacts = impacts.size ? others<Named>(impactsThere, impacts) : [];
    const oldUrgencies = urgencies.size ? others<Named>(urgenciesThere, urgencies) : [];
    await tx.impact.updateMany({ where: { id: { in: oldImpacts.map((o) => o.id) } }, data: { isActive: false } });
    await tx.urgency.updateMany({ where: { id: { in: oldUrgencies.map((o) => o.id) } }, data: { isActive: false } });
    if (oldImpacts.length) report.switchedOff.impact = oldImpacts.map((o) => o.name);
    if (oldUrgencies.length) report.switchedOff.urgency = oldUrgencies.map((o) => o.name);
  }
  for (const r of rows.filter((x) => x.list === "priority")) {
    const impact = impacts.get(r.category.toLowerCase());
    const urgency = urgencies.get(r.subCategory.toLowerCase());
    const priority = priorities.find((p) => same(p.name, r.value));
    if (!impact || !urgency || !priority) {
      report.notes.push(`Priority of "${r.category}" and "${r.subCategory}": ${!priority ? `there is no priority "${r.value}"` : "the file does not list that impact or urgency"}.`);
      continue;
    }
    const key = { impactId: impact.id, urgencyId: urgency.id };
    if (await tx.priorityMatrix.findUnique({ where: { impactId_urgencyId: key } })) report.kept++;
    else {
      await tx.priorityMatrix.create({ data: { ...key, priorityId: priority.id } });
      count(report, "priority matrix cell");
    }
  }
}

function createField(tx: Tx, f: NewField, sortOrder: number) {
  return tx.customField.create({
    data: {
      key: f.key,
      label: f.label,
      type: f.type,
      helpText: f.helpText ?? null,
      showInPortal: true,
      portalPlacedOnly: true,
      holdsPii: f.pii ?? false,
      eraseOnAnonymize: f.pii ?? false,
      sortOrder,
      ...(f.key === MAKE_KEY ? { categoryChoices: {} } : {}),
    },
  });
}

/** The additional fields, and the portal form of the default incident and service request templates (only one that still has the usual form). */
async function setUpForms(tx: Tx, report: LoadReport) {
  let usable = true;
  for (const [i, f] of FORM_FIELDS.entries()) {
    const there = await tx.customField.findUnique({ where: { key: f.key } });
    if (!there) {
      await createField(tx, f, i);
      count(report, "additional field");
    } else {
      if (there.type !== f.type || !there.showInPortal || !there.isActive) {
        usable = false;
        report.notes.push(`The additional field "${there.label}" (${f.key}) is there with other settings and was left as it is.`);
      }
    }
  }
  for (const kind of ["INCIDENT", "SERVICE_REQUEST"] as const) {
    const template = await tx.requestTemplate.findFirst({ where: { kind, isDefault: true, isActive: true } });
    if (!template) {
      report.notes.push(`There is no active default ${kind === "INCIDENT" ? "incident" : "service request"} template: no portal form was set up for it.`);
      continue;
    }
    if (!template.showToRequester) report.notes.push(`Requesters are not shown the template "${template.name}".`);
    const form = requesterForm(kind);
    if (!template.requesterLayout) {
      await tx.requestTemplate.update({ where: { id: template.id }, data: { requesterLayout: form as unknown as Prisma.InputJsonValue } });
      count(report, "portal form");
    } else if (JSON.stringify(parseRequesterLayout(template.requesterLayout)) !== JSON.stringify(form)) {
      report.notes.push(`The template "${template.name}" has a requester view of its own and was left as it is: place the fields in Setup > Request templates.`);
    }
  }
  if (!usable) report.notes.push("Check those fields in Setup > Additional request fields before requesters use the form.");
}
