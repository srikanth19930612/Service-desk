// Phase 460: customers and their sites from a spreadsheet, one row a site. A customer written in
// different ways is one customer (see customers/match), an existing site without a customer is put
// under it together with its people and requests, and a row that is not clear is left out with the
// reason. Nothing is ever taken off a customer: its other sites and its mail domains stay.
import type { Prisma } from "@/generated/prisma/client";
import { audit } from "@/lib/audit";
import { matchCustomer } from "@/lib/customers/match";
import { joinSite, saveCustomer } from "@/lib/customers/service";
import { db } from "@/lib/db";
import { readImportTable } from "./table";
import { ImportStop, technicianFinder, type PlannedImport, type WizardRow } from "./plan";

type Tx = Prisma.TransactionClient;
const n = (x: number, one: string, many = `${one}s`) => `${x} ${x === 1 ? one : many}`;

const COLUMNS = {
  // Not "Company": in a tracker of one's own contracts that is the company that bills them.
  customer: ["customer", "client", "customercompany", "clientname"],
  code: ["shortname", "code"],
  manager: ["accountmanager", "accountmanageremail"],
  site: ["site", "sitename"],
  address: ["address", "siteaddress"],
  contact: ["sitecontact", "contact"],
} as const;
type Field = keyof typeof COLUMNS;

export const CUSTOMER_IMPORT_COLUMNS = ["customer", "short name", "account manager", "site", "address", "site contact"] as const;
export const CUSTOMER_IMPORT_SAMPLE =
  'Customer,Short name,Account manager,Site,Address,Site contact\nExample Traders Pvt Ltd,EXT,,Example Traders Pune,"Plot 4, Example Road, Pune 411001",Priya Nair +91 98000 00000\nExample Traders Pvt Ltd,,,Example Traders Nagpur,,\nSample Mills Limited,,,Sample Mills Works,"Mill Road, Nashik",';

/** A site's description holds what is known of the place: its address, and whom to ask for there. */
const describe = (address: string, contact: string) => [address, contact && `Contact: ${contact}`].filter(Boolean).join("\n").slice(0, 2000);
const nameKey = (s: string) => s.trim().replace(/\s+/g, " ").toLowerCase();

type Company = {
  id: string | null;
  name: string;
  code: string | null;
  accountManagerId: string | null;
  /** The row that first named a customer the desk does not have. */
  line: number;
  newCode?: string;
  newManagerId?: string;
  sites: { id: string | null; name: string; description: string | null; customerId: string | null; joins: boolean; describe: string }[];
};

export async function planCustomers(source: string | Uint8Array, actorId: string, maxRows: number): Promise<PlannedImport> {
  const table = readImportTable<Field>(source, COLUMNS, [["customer"]], { customer: "Customer" }, maxRows);
  const [customers, sites, technician] = await Promise.all([
    db.customer.findMany({ select: { id: true, name: true, code: true, accountManagerId: true, isActive: true } }),
    db.site.findMany({
      select: { id: true, name: true, description: true, customerId: true, customer: { select: { name: true } }, _count: { select: { users: { where: { userType: "REQUESTER", customerId: null } }, requests: { where: { customerId: null } } } } },
    }),
    technicianFinder(),
  ]);
  const companies: Company[] = customers.map((c) => ({ ...c, line: 0, sites: [] }));
  const siteByName = new Map(sites.map((s) => [nameKey(s.name), s]));
  /** Which row of the file already spoke of a site. */
  const seen = new Map<string, { line: number; company: Company }>();
  const counts = { customers: 0, sites: 0, moved: 0, people: 0, requests: 0 };
  const written = new Set<Company>();

  const rows = table.rows.map(({ line, cells }): WizardRow => {
    const label = [cells.customer, cells.site].filter(Boolean).join(" › ").slice(0, 300) || "(no customer)";
    const row = (state: WizardRow["state"], note: string, apply?: WizardRow["apply"]): WizardRow => ({ line, label, existing: state !== "ADD", errors: [], state, note, apply: apply ?? (async () => {}) });
    const skip = (why: string) => row("SKIP", why);
    if (!cells.customer) return skip("No customer is named.");
    if (cells.customer.length > 200 || cells.site.length > 200) return skip("The name is longer than 200 characters.");
    const match = matchCustomer(companies, cells.customer);
    if (match && "unclear" in match) return skip(`Not clear which customer this is: ${match.unclear.map((c) => c.name).join(" or ")}.`);
    if (match?.found.id && !customers.find((c) => c.id === match.found.id)?.isActive) return skip(`${match.found.name} is switched off.`);

    const manager = cells.manager ? technician(cells.manager) : null;
    if (cells.manager && !manager) return skip(`No technician called ${cells.manager}.`);
    const siteKey = nameKey(cells.site);
    const site = cells.site ? siteByName.get(siteKey) : undefined;
    const before = cells.site ? seen.get(siteKey) : undefined;
    if (before) {
      return skip(before.company === match?.found ? `The same site as on line ${before.line}.` : `Line ${before.line} gives a site of this name to ${before.company.name}. Site names are used once: write the customer's name in front.`);
    }
    if (site?.customerId && site.customerId !== match?.found.id) return skip(`A site called ${site.name} belongs to ${site.customer?.name}. Site names are used once: write the customer's name in front.`);

    // From here on the row counts.
    const notes: string[] = [];
    let state: WizardRow["state"] = "SAME";
    let company = match?.found;
    if (!company) {
      company = { id: null, name: cells.customer.trim().replace(/\s+/g, " "), code: null, accountManagerId: null, line, sites: [] };
      companies.push(company);
      counts.customers++;
      state = "ADD";
      notes.push("New customer.");
    } else if (company.name.toLowerCase() !== cells.customer.trim().toLowerCase()) notes.push(`Read as ${company.name}.`);
    const code = cells.code.slice(0, 50);
    if (code && code !== (company.newCode ?? company.code)) {
      const taken = companies.find((c) => c !== company && (c.newCode ?? c.code)?.toLowerCase() === code.toLowerCase());
      if (taken) notes.push(`The short name ${code} is ${taken.name}'s and is left out.`);
      else {
        company.newCode = code;
        if (state === "SAME") state = "UPDATE";
        notes.push("Short name.");
      }
    }
    if (manager && manager.id !== (company.newManagerId ?? company.accountManagerId)) {
      company.newManagerId = manager.id;
      if (state === "SAME") state = "UPDATE";
      notes.push("Account manager.");
    }
    if (cells.site) {
      const text = describe(cells.address, cells.contact);
      seen.set(siteKey, { line, company });
      if (!site) {
        company.sites.push({ id: null, name: cells.site.trim().replace(/\s+/g, " "), description: null, customerId: null, joins: true, describe: text });
        counts.sites++;
        state = "ADD";
        notes.push("New site.");
      } else {
        const joins = !site.customerId;
        const changes = Boolean(text) && text !== (site.description ?? "");
        if (joins || changes) {
          company.sites.push({ id: site.id, name: site.name, description: site.description, customerId: site.customerId, joins, describe: changes ? text : "" });
          if (state === "SAME") state = "UPDATE";
        }
        if (joins) {
          counts.moved++;
          counts.people += site._count.users;
          counts.requests += site._count.requests;
          notes.push(`The site is put under the customer${site._count.users || site._count.requests ? `, with ${n(site._count.users, "person", "people")} and ${n(site._count.requests, "request")}` : ""}.`);
        }
        if (changes) notes.push("Address.");
      }
    }
    const group = company;
    // The first of a customer's rows writes all of them, so the customer is saved once.
    return row(state, notes.join(" "), async (tx) => {
      if (written.has(group)) return;
      written.add(group);
      await write(tx, actorId, group);
    });
  });

  return {
    rows,
    sheet: table.sheet,
    unread: table.unread,
    summary: [
      `${n(counts.customers, "new customer")} and ${n(counts.sites, "new site")}.`,
      ...(counts.moved ? [`${n(counts.moved, "site")} the desk already has ${counts.moved === 1 ? "goes" : "go"} under a customer, with ${n(counts.people, "person", "people")} and ${n(counts.requests, "request")}.`] : []),
    ],
  };
}

async function write(tx: Tx, actorId: string, company: Company) {
  const siteIds: string[] = [];
  for (const s of company.sites) {
    if (s.id) {
      if (s.describe) {
        await tx.site.update({ where: { id: s.id }, data: { description: s.describe } });
        await audit({ actorId, action: "update", entityType: "Site", entityId: s.id, changes: { description: s.describe } }, tx);
      }
      siteIds.push(s.id);
      continue;
    }
    const data = { name: s.name, description: s.describe || null };
    const made = await tx.site.create({ data, select: { id: true } });
    await audit({ actorId, action: "create", entityType: "Site", entityId: made.id, changes: data }, tx);
    siteIds.push(made.id);
  }
  const now = company.id
    ? await tx.customer.findUnique({ where: { id: company.id }, select: { name: true, code: true, description: true, isActive: true, accountManagerId: true, domains: { select: { domain: true } }, sites: { select: { id: true } } } })
    : null;
  let customerId = company.id;
  // Only its sites' addresses changed: the customer itself stays as it is.
  if (!customerId || company.newCode || company.newManagerId || company.sites.some((s) => s.joins)) {
    const saved = await saveCustomer(
      actorId,
      company.id,
      {
        name: now?.name ?? company.name,
        code: company.newCode ?? now?.code ?? null,
        description: now?.description ?? null,
        isActive: now?.isActive ?? true,
        accountManagerId: company.newManagerId ?? now?.accountManagerId ?? null,
        domains: now?.domains.map((d) => d.domain) ?? [],
        siteIds: [...new Set([...(now?.sites.map((s) => s.id) ?? []), ...siteIds])],
      },
      tx,
    );
    if ("error" in saved) throw new ImportStop(`${company.name}: ${Object.values(saved.fieldErrors).flat().join(" ")}`);
    customerId = saved.id;
  }
  for (const s of company.sites) if (s.id && s.joins) await joinSite(tx, actorId, customerId, { id: s.id, name: s.name });
}
