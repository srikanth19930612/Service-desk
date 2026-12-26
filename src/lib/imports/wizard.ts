// Import wizard for go-live data: simple lists (sites, departments, technician groups,
// categories, vendors), past requests and projects (Phase 146). Like the user and asset imports, every row is
// checked first and nothing is written unless all rows are fine; then everything is written
// in one transaction and the run is recorded in the import history. Customers and service contracts
// (Phase 460) come from the spreadsheets people keep, so a row of theirs may be left out with the reason.
import { csvRecords, CsvError } from "@/lib/assets/csv";
import { audit } from "@/lib/audit";
import { db } from "@/lib/db";
import { CONTRACT_IMPORT_COLUMNS, CONTRACT_IMPORT_SAMPLE, planContracts } from "@/lib/imports/contracts";
import { CUSTOMER_IMPORT_COLUMNS, CUSTOMER_IMPORT_SAMPLE, planCustomers } from "@/lib/imports/customers";
import type { PlannedImport, WizardRow } from "@/lib/imports/plan";
import { PROJECT_IMPORT_COLUMNS, PROJECT_IMPORT_SAMPLE, validateProjectRows } from "@/lib/imports/projects";
import { DateTime } from "luxon";
import { appTimeZone } from "@/lib/time";
import { XlsxError } from "@/lib/xlsx-read";

export const WIZARD_MODULES = {
  sites: { label: "Sites", columns: ["name", "description", "time zone"], sample: "name,description,time zone\nPune Office,Second office,Asia/Kolkata" },
  departments: { label: "Departments", columns: ["name", "site", "description"], sample: "name,site,description\nFinance,Head Office,Accounts and payroll" },
  groups: { label: "Technician groups", columns: ["name", "description", "email"], sample: "name,description,email\nNetwork,Network and Wi-Fi,network@example.com" },
  categories: { label: "Categories", columns: ["category", "sub category", "item"], sample: "category,sub category,item\nHardware,Monitor,Flickering" },
  vendors: { label: "Vendors", columns: ["name", "description", "contact name", "email", "phone"], sample: "name,description,contact name,email,phone\nAcme Supplies,Laptops,Ravi Kumar,sales@acme.example,+91 98000 00000" },
  requests: {
    label: "Requests (past tickets)",
    columns: ["subject", "description", "requester email", "type", "status", "priority", "category", "technician email", "group", "site", "created at", "resolved at", "resolution"],
    sample:
      "subject,description,requester email,type,status,priority,category,technician email,group,site,created at,resolved at,resolution\nPrinter offline,Floor 2 printer,someone@example.com,incident,Closed,Medium,Hardware,,,,2026-01-05 10:30,2026-01-05 12:00,Restarted the spooler",
  },
  projects: { label: "Projects", columns: PROJECT_IMPORT_COLUMNS, sample: PROJECT_IMPORT_SAMPLE },
  customers: { label: "Customers and sites", columns: CUSTOMER_IMPORT_COLUMNS, sample: CUSTOMER_IMPORT_SAMPLE },
  contracts: { label: "Service contracts", columns: CONTRACT_IMPORT_COLUMNS, sample: CONTRACT_IMPORT_SAMPLE },
} as const;
export type WizardModule = keyof typeof WIZARD_MODULES;
export const isWizardModule = (v: string): v is WizardModule => v in WIZARD_MODULES;
export const MAX_WIZARD_ROWS = 3000;
/** The imports that also take an Excel workbook, and that may leave rows out. */
export const takesExcel = (m: WizardModule) => m === "customers" || m === "contracts";
export type { WizardRow };

const byName = <T extends { name: string }>(rows: T[], name: string) => rows.find((r) => r.name.toLowerCase() === name.trim().toLowerCase());
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** "2026-01-05 10:30" or "2026-01-05", read in the desk's time zone. */
function readWhen(v: string): Date | null {
  const d = DateTime.fromFormat(v.trim(), v.includes(":") ? "yyyy-MM-dd HH:mm" : "yyyy-MM-dd", { zone: appTimeZone() });
  return d.isValid ? d.toJSDate() : null;
}

/** `ctx` names who imports and from which file, for what the rows write about themselves. */
export async function validateWizard(module: WizardModule, source: string | Uint8Array, ctx?: { actorId: string; fileName: string }): Promise<PlannedImport> {
  if (module === "customers" || module === "contracts") {
    if (!ctx) throw new Error("Customers and contracts are imported on someone's behalf.");
    try {
      const plan = await (module === "customers" ? planCustomers : planContracts)(source, ctx.actorId, MAX_WIZARD_ROWS);
      return plan.rows.length ? plan : { rows: [], error: "The file has no rows." };
    } catch (err) {
      if (err instanceof CsvError || err instanceof XlsxError) return { rows: [], error: err.message };
      throw err;
    }
  }
  const text = typeof source === "string" ? source : new TextDecoder().decode(source);
  let parsed;
  try {
    parsed = csvRecords(text, MAX_WIZARD_ROWS);
  } catch (err) {
    if (err instanceof CsvError) return { rows: [], error: err.message };
    throw err;
  }
  if (!parsed.records.length) return { rows: [], error: "The file has no rows." };
  const need = module === "categories" ? "category" : module === "requests" ? "subject" : module === "projects" ? "title" : "name";
  if (!parsed.headers.includes(need)) return { rows: [], error: `The first line must name the columns, including "${need}".` };
  const records = parsed.records;
  const line = (i: number) => i + 2;
  if (module === "projects") {
    if (!ctx) throw new Error("Projects are imported on someone's behalf.");
    return { rows: await validateProjectRows(records, ctx) };
  }

  if (module === "sites") {
    const existing = await db.site.findMany({ select: { id: true, name: true } });
    return {
      rows: records.map((r, i) => {
        const errors: string[] = [];
        const name = r.name?.slice(0, 200) ?? "";
        if (!name) errors.push("A name is needed.");
        const tz = r.timezone;
        if (tz && !DateTime.now().setZone(tz).isValid) errors.push(`"${tz}" is not a time zone.`);
        const found = byName(existing, name);
        const data = { ...(r.description ? { description: r.description.slice(0, 2000) } : {}), ...(tz ? { timeZone: tz } : {}) };
        return { line: line(i), label: name, existing: Boolean(found), errors, apply: async (tx) => void (found ? await tx.site.update({ where: { id: found.id }, data }) : await tx.site.create({ data: { name, ...data } })) };
      }),
    };
  }

  if (module === "departments") {
    const [existing, sites] = await Promise.all([db.department.findMany({ select: { id: true, name: true, siteId: true } }), db.site.findMany({ select: { id: true, name: true } })]);
    return {
      rows: records.map((r, i) => {
        const errors: string[] = [];
        const name = r.name?.slice(0, 200) ?? "";
        if (!name) errors.push("A name is needed.");
        const site = r.site ? byName(sites, r.site) : null;
        if (r.site && !site) errors.push(`No site called "${r.site}".`);
        const found = existing.find((d) => d.name.toLowerCase() === name.toLowerCase() && d.siteId === (site?.id ?? null));
        const data = r.description ? { description: r.description.slice(0, 2000) } : {};
        return {
          line: line(i),
          label: site ? `${name} (${site.name})` : name,
          existing: Boolean(found),
          errors,
          apply: async (tx) => void (found ? await tx.department.update({ where: { id: found.id }, data }) : await tx.department.create({ data: { name, siteId: site?.id ?? null, ...data } })),
        };
      }),
    };
  }

  if (module === "groups") {
    const existing = await db.technicianGroup.findMany({ select: { id: true, name: true } });
    return {
      rows: records.map((r, i) => {
        const errors: string[] = [];
        const name = r.name?.slice(0, 200) ?? "";
        if (!name) errors.push("A name is needed.");
        if (r.email && !EMAIL.test(r.email)) errors.push("Enter a valid email address.");
        const found = byName(existing, name);
        const data = { ...(r.description ? { description: r.description.slice(0, 2000) } : {}), ...(r.email ? { email: r.email.toLowerCase() } : {}) };
        return { line: line(i), label: name, existing: Boolean(found), errors, apply: async (tx) => void (found ? await tx.technicianGroup.update({ where: { id: found.id }, data }) : await tx.technicianGroup.create({ data: { name, ...data } })) };
      }),
    };
  }

  if (module === "categories") {
    return {
      rows: records.map((r, i) => {
        const errors: string[] = [];
        const category = r.category?.slice(0, 200) ?? "";
        const sub = r.subcategory?.slice(0, 200) ?? "";
        const item = r.item?.slice(0, 200) ?? "";
        if (!category) errors.push("A category is needed.");
        if (item && !sub) errors.push("An item needs a sub category.");
        return {
          line: line(i),
          label: [category, sub, item].filter(Boolean).join(" › "),
          existing: false,
          errors,
          apply: async (tx) => {
            // Each level is found by name or added, so rows can share a category.
            const c = (await tx.category.findFirst({ where: { name: { equals: category, mode: "insensitive" } } })) ?? (await tx.category.create({ data: { name: category } }));
            if (!sub) return;
            const s = (await tx.subCategory.findFirst({ where: { categoryId: c.id, name: { equals: sub, mode: "insensitive" } } })) ?? (await tx.subCategory.create({ data: { categoryId: c.id, name: sub } }));
            if (!item) return;
            const found = await tx.item.findFirst({ where: { subCategoryId: s.id, name: { equals: item, mode: "insensitive" } } });
            if (!found) await tx.item.create({ data: { subCategoryId: s.id, name: item } });
          },
        };
      }),
    };
  }

  if (module === "vendors") {
    const existing = await db.vendor.findMany({ select: { id: true, name: true } });
    return {
      rows: records.map((r, i) => {
        const errors: string[] = [];
        const name = r.name?.slice(0, 200) ?? "";
        if (!name) errors.push("A name is needed.");
        if (r.email && !EMAIL.test(r.email)) errors.push("Enter a valid email address.");
        const found = byName(existing, name);
        const data = {
          ...(r.description ? { description: r.description.slice(0, 2000) } : {}),
          ...(r.contactname ? { contactName: r.contactname.slice(0, 200) } : {}),
          ...(r.email ? { email: r.email.toLowerCase() } : {}),
          ...(r.phone ? { phone: r.phone.slice(0, 50) } : {}),
        };
        return { line: line(i), label: name, existing: Boolean(found), errors, apply: async (tx) => void (found ? await tx.vendor.update({ where: { id: found.id }, data }) : await tx.vendor.create({ data: { name, ...data } })) };
      }),
    };
  }

  // Past requests: always added (never matched), with their original dates, and without
  // notifications, SLA clocks or rules, since they are history.
  const emails = [...new Set(records.flatMap((r) => [r.requesteremail, r.technicianemail]).filter(Boolean).map((e) => e!.toLowerCase()))];
  const [people, statuses, priorities, categories, groups, sites] = await Promise.all([
    db.user.findMany({ where: { email: { in: emails } }, select: { id: true, email: true, userType: true } }),
    db.status.findMany({ select: { id: true, name: true, statusType: true, systemKey: true } }),
    db.priority.findMany({ select: { id: true, name: true } }),
    db.category.findMany({ select: { id: true, name: true } }),
    db.technicianGroup.findMany({ select: { id: true, name: true } }),
    db.site.findMany({ select: { id: true, name: true } }),
  ]);
  const closed = statuses.find((s) => s.systemKey === "closed");
  return {
    rows: records.map((r, i) => {
      const errors: string[] = [];
      const subject = r.subject?.slice(0, 250) ?? "";
      if (!subject) errors.push("A subject is needed.");
      const requester = people.find((p) => p.email === (r.requesteremail ?? "").toLowerCase());
      if (!requester) errors.push(r.requesteremail ? `No user with the email ${r.requesteremail}; import users first.` : "A requester email is needed.");
      const technician = r.technicianemail ? people.find((p) => p.email === r.technicianemail.toLowerCase() && p.userType === "TECHNICIAN") : null;
      if (r.technicianemail && !technician) errors.push(`No technician with the email ${r.technicianemail}.`);
      const type = (r.type ?? "").toLowerCase();
      if (type && type !== "incident" && type !== "service request") errors.push('Type must be "incident" or "service request".');
      const status = r.status ? byName(statuses, r.status) : closed;
      if (!status) errors.push(`No status called "${r.status}".`);
      const priority = r.priority ? byName(priorities, r.priority) : null;
      if (r.priority && !priority) errors.push(`No priority called "${r.priority}".`);
      const category = r.category ? byName(categories, r.category) : null;
      if (r.category && !category) errors.push(`No category called "${r.category}".`);
      const group = r.group ? byName(groups, r.group) : null;
      if (r.group && !group) errors.push(`No technician group called "${r.group}".`);
      const site = r.site ? byName(sites, r.site) : null;
      if (r.site && !site) errors.push(`No site called "${r.site}".`);
      const createdAt = r.createdat ? readWhen(r.createdat) : new Date();
      if (!createdAt) errors.push('Write "created at" as YYYY-MM-DD HH:MM.');
      const resolvedAt = r.resolvedat ? readWhen(r.resolvedat) : null;
      if (r.resolvedat && !resolvedAt) errors.push('Write "resolved at" as YYYY-MM-DD HH:MM.');
      if (createdAt && createdAt > new Date()) errors.push("The creation date is in the future.");
      if (createdAt && resolvedAt && resolvedAt < createdAt) errors.push("Resolved before it was created.");
      const done = status?.statusType === "COMPLETED";
      return {
        line: line(i),
        label: subject,
        existing: false,
        errors,
        apply: async (tx) => {
          const [{ nextval }] = await tx.$queryRaw<{ nextval: bigint }[]>`SELECT nextval('request_number_seq')`;
          const at = createdAt!;
          const finished = done ? (resolvedAt ?? at) : null;
          const req = await tx.request.create({
            data: {
              number: Number(nextval),
              kind: type === "service request" ? "SERVICE_REQUEST" : "INCIDENT",
              subject,
              description: r.description ?? "",
              requesterId: requester!.id,
              technicianId: technician?.id ?? null,
              groupId: group?.id ?? null,
              siteId: site?.id ?? null,
              statusId: status!.id,
              priorityId: priority?.id ?? null,
              categoryId: category?.id ?? null,
              resolution: r.resolution || null,
              createdAt: at,
              lastActivityAt: finished ?? at,
              resolvedAt: finished,
              closedAt: done && status!.systemKey !== "resolved" ? finished : null,
            },
          });
          await tx.auditLog.create({ data: { actorType: "system", action: "request.imported", entityType: "Request", entityId: req.id, createdAt: at } });
        },
      };
    }),
  };
}

export async function applyWizard(module: WizardModule, fileName: string, rows: WizardRow[], actorId: string) {
  if (rows.some((r) => r.errors.length)) throw new Error("Fix the rows with problems first.");
  return db.$transaction(
    async (tx) => {
      // Rows that change nothing, or are left out, are counted and not written.
      const todo = rows.filter((r) => r.state !== "SAME" && r.state !== "SKIP");
      for (const r of todo) await r.apply(tx);
      const created = todo.filter((r) => !r.existing).length;
      const updated = todo.length - created;
      const skipped = rows.filter((r) => r.state === "SKIP").length;
      await tx.importRun.create({ data: { module, fileName: fileName.slice(0, 200), rows: rows.length, created, updated, createdById: actorId } });
      await audit({ actorId, action: "import", entityType: module, changes: { fileName, created, updated, ...(skipped ? { skipped } : {}) } }, tx);
      return { created, updated, ...(rows.some((r) => r.state) ? { skipped } : {}) };
    },
    { timeout: 180_000 },
  );
}

/** Records a run made by one of the other importers (users, assets). */
export const recordImportRun = (module: string, fileName: string, rows: number, created: number, updated: number, actorId: string) =>
  db.importRun.create({ data: { module, fileName: fileName.slice(0, 200), rows, created, updated, createdById: actorId } });
