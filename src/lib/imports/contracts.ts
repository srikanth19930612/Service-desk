// Phase 460: service contracts from a spreadsheet, one row a contract, written to be loaded again
// every year: a contract the desk has is found by its number and only what differs is changed; a
// new one is tied to the contract it follows on from. A row that is not clear is left out with the
// reason. Loading sends no mail (holdReminders) and plans no visit in the past.
import type { Prisma } from "@/generated/prisma/client";
import { matchCustomer } from "@/lib/customers/match";
import { db } from "@/lib/db";
import { holdReminders, linkRenewal, saveServiceContract, type ServiceContractInput } from "@/lib/service-contracts/service";
import { DAY_MS, VISIT_FREQUENCY, isoDay, serviceContractRef, type InvoiceTiming, type ServiceBilling, type ServiceContractKind, type VisitFrequency } from "@/lib/service-contracts/terms";
import { ImportStop, technicianFinder, type PlannedImport, type WizardRow } from "./plan";
import { readAmount, readDay, readImportTable } from "./table";

type Tx = Prisma.TransactionClient;

const COLUMNS = {
  customer: ["customer", "client", "customercompany", "clientname"],
  contractNo: ["contractno", "contractnumber"],
  name: ["contractname", "contract", "sitename", "name"],
  site: ["site", "sites"],
  kind: ["typeofamcs", "typeofamc", "contracttype", "kind", "type"],
  customerRef: ["ponumber", "pono", "customerreference", "customerorder"],
  start: ["startdate", "amcstartdate", "start"],
  end: ["enddate", "amcenddate", "end"],
  value: ["value", "povalue", "contractvalue"],
  gst: ["gst", "gstrate"],
  billing: ["billing", "billingschedule"],
  bill: ["billingvalue", "amountperbill"],
  // Not "Reports": a monthly report is not a monthly visit.
  visits: ["visits", "visitfrequency"],
  engineer: ["engineer", "engineers", "visitteam"],
  owner: ["owner", "owneremail"],
  contactName: ["contactname", "contactperson"],
  contactEmail: ["contactemail", "contactmail", "customermail"],
  contactPhone: ["contactphone", "contactno"],
  address: ["address", "siteaddress"],
  siteContact: ["sitecontact"],
  description: ["description", "remarks"],
  renewalNotes: ["renewalnotes", "quotestatus"],
  cameras: ["cameras"],
  renews: ["renews", "renewalof", "earliercontractno"],
} as const;
type Field = keyof typeof COLUMNS;

export const CONTRACT_IMPORT_COLUMNS = [
  "contract no",
  "customer",
  "contract name",
  "site",
  "type",
  "PO number",
  "start date",
  "end date",
  "value",
  "GST",
  "billing",
  "amount per bill",
  "visits",
  "engineer",
  "owner",
  "contact name",
  "contact email",
  "contact phone",
  "address",
  "site contact",
  "description",
  "renewal notes",
  "cameras",
  "renews",
] as const;
export const CONTRACT_IMPORT_SAMPLE =
  "Contract No,Customer,Contract name,Site,Type,PO Number,Start date,End date,Value,GST,Billing,Visits,Engineer,Owner,Contact name,Contact email,Renews\n" +
  "101_2,Example Traders Pvt Ltd,Example Traders Pune CCTV,Example Traders Pune,CAMC,PO-2041,2027-04-01,2028-03-31,240000,18,Quarterly (After),Quarterly,,,Priya Nair,priya@example.com,101_1";

/** The reminder days a contract made on the form starts with. */
const REMIND_DAYS = 90;
/** A contract that starts this near to another's end, at the same place under the same name, follows on from it. */
const RENEWAL_GAP_DAYS = 45;

/** The contract kind a word means. "AMC" by itself leaves the parts out, as "NCAMC" (non-comprehensive) does. */
export function readKind(text: string): ServiceContractKind | null {
  const v = text.toLowerCase().replace(/[^a-z]/g, "");
  if (["amc", "ncamc", "noncomprehensive", "noncomprehensiveamc", "annualmaintenance"].includes(v)) return "AMC";
  if (["camc", "cmc", "comprehensive", "comprehensiveamc", "comprehensivemaintenance"].includes(v)) return "CMC";
  if (["om", "oandm", "operationsandmaintenance", "operationandmaintenance", "manpower"].includes(v)) return "OM";
  if (["warranty", "warrantysupport"].includes(v)) return "WARRANTY";
  if (["other", "ofcrental", "rental"].includes(v)) return "OTHER";
  return null;
}

/** "Quarterly (Advanced)" as a cycle, when the bill comes, and a note for a cycle the desk has no word for. Null when it is not clear. */
export function readBilling(text: string): { billing: ServiceBilling | null; timing: InvoiceTiming | null; note: string } | null {
  const v = text.toLowerCase();
  const timing = /advance/.test(v) ? "ADVANCE" : /after|arrear/.test(v) ? "ARREARS" : null;
  const of = (billing: ServiceBilling | null, note = "") => ({ billing, timing: timing as InvoiceTiming | null, note });
  if (/bi.?month|two.?month|2.?month/.test(v)) return of(null, "Billed every two months.");
  if (/half/.test(v)) return of("HALF_YEARLY");
  if (/quarter/.test(v)) return of("QUARTERLY");
  if (/month/.test(v)) return of("MONTHLY");
  if (/annual|year/.test(v)) return of("YEARLY");
  if (/once|one.?time/.test(v)) return of("ONE_TIME");
  return null;
}

/** How often a preventive visit is made: "Quarterly", or a report named after one ("Quarterly PM"). "" for none; null when it is not clear. */
export function readVisits(text: string): VisitFrequency | "" | null {
  const v = text.toLowerCase();
  // A monthly work report is what engineers at the site send: no visit is planned for it.
  if (/^\s*(no|none|nil|0)\b/.test(v) || /work report/.test(v)) return "";
  const perYear: Record<string, VisitFrequency> = { "1": "YEARLY", "2": "HALF_YEARLY", "4": "QUARTERLY", "6": "BI_MONTHLY", "12": "MONTHLY" };
  if (perYear[v.trim()]) return perYear[v.trim()];
  if (/bi.?month|two.?month/.test(v)) return "BI_MONTHLY";
  if (/half/.test(v)) return "HALF_YEARLY";
  if (/quat?r?ter|quart/.test(v)) return "QUARTERLY";
  if (/month/.test(v)) return "MONTHLY";
  if (/annual|year/.test(v)) return "YEARLY";
  return null;
}

/** A contract's name without what changes from term to term: "(Old)", "(New)", "(6 Months)", "(Extension)", "(2nd Year)". */
export function termlessName(name: string): string {
  return name
    .toLowerCase()
    .replace(/[([]([^)\]]*)[)\]]/g, (whole, inside: string) => (/^\s*(old|new|ext\w*|renew\w*|\d+\s*(months?|years?|days?)|\d+\s*(st|nd|rd|th)\s*(year|term|renewal))\s*$/.test(inside) ? " " : ` ${inside} `))
    .replace(/\b(extension|renewal)\s*$/g, " ")
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();
}

/** The next day a visit falls on: the middle of each cycle of the term, as visits spread evenly do. Null when none is left. */
export function nextVisit(start: Date, end: Date, frequency: VisitFrequency, now: Date): Date | null {
  const months = VISIT_FREQUENCY[frequency].months;
  const monthOn = (k: number) => {
    const last = new Date(Date.UTC(start.getUTCFullYear(), start.getUTCMonth() + k + 1, 0)).getUTCDate();
    return Date.UTC(start.getUTCFullYear(), start.getUTCMonth() + k, Math.min(start.getUTCDate(), last));
  };
  for (let k = 0; k < 600; k++) {
    const from = monthOn(k * months);
    const middle = new Date(from + Math.floor((monthOn((k + 1) * months) - from) / 2 / DAY_MS) * DAY_MS);
    if (middle.getTime() > end.getTime()) return null;
    if (middle.getTime() > now.getTime()) return middle;
  }
  return null;
}

const nameKey = (s: string) => s.trim().replace(/\s+/g, " ").toLowerCase();
const numberKey = (s: string) => s.trim().replace(/\s+/g, "").toLowerCase();
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const rupees = (n: number) => n.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

/** What is known of a contract, on the desk or in the file, to find the one a row means and the one it follows on from. */
type Known = { id: string | null; ref: string; no: string; name: string; customerId: string; siteIds: string[]; allSites: boolean; start: Date; end: Date; renewed: boolean; follows: boolean };

const CONTRACT = { sites: { select: { siteId: true, address: true, contact: true } }, slas: { select: { slaId: true } }, renewedBy: { select: { id: true } }, _count: { select: { assets: true } } } as const;
type Current = Prisma.ServiceContractGetPayload<{ include: typeof CONTRACT }>;

/** A contract as the form would send it: what the upload does not change is sent back as it is. */
const asInput = (c: Current): ServiceContractInput => ({
  name: c.name,
  kind: c.kind,
  customerRef: c.customerRef,
  customerId: c.customerId,
  description: c.description,
  startDate: c.startDate,
  endDate: c.endDate,
  value: c.value?.toString() ?? null,
  billing: c.billing,
  visitsPerYear: c.visitsPerYear,
  allSites: c.allSites,
  siteIds: c.sites.map((s) => s.siteId),
  slaIds: c.slas.map((s) => s.slaId),
  ownerId: c.ownerId,
  notifyDaysBefore: c.notifyDaysBefore,
});

export async function planContracts(source: string | Uint8Array, actorId: string, maxRows: number, now = new Date()): Promise<PlannedImport> {
  const table = readImportTable<Field>(source, COLUMNS, [["contractNo", "name"], ["start"], ["end"]], { contractNo: "Contract No", name: "Contract name", start: "Start date", end: "End date" }, maxRows);
  const [customers, sites, contracts, technician] = await Promise.all([
    db.customer.findMany({ select: { id: true, name: true, code: true, isActive: true } }),
    db.site.findMany({ where: { customerId: { not: null } }, select: { id: true, name: true, customerId: true } }),
    db.serviceContract.findMany({ include: CONTRACT }),
    technicianFinder(),
  ]);
  const customerName = new Map(customers.map((c) => [c.id, c.name]));
  const siteName = new Map(sites.map((s) => [s.id, s.name]));
  const known: Known[] = contracts.map((c) => ({
    id: c.id,
    ref: serviceContractRef(c.number),
    no: numberKey(c.contractNo ?? ""),
    name: c.name,
    customerId: c.customerId,
    siteIds: c.sites.map((s) => s.siteId),
    allSites: c.allSites,
    start: c.startDate,
    end: c.endDate,
    renewed: Boolean(c.renewedBy),
    follows: Boolean(c.renewedFromId),
  }));
  const taken = new Map<Known, number>();
  const numbersInFile = new Set(table.rows.map((r) => numberKey(r.cells.contractNo)));
  const counts = { ADD: 0, UPDATE: 0, SAME: 0, SKIP: 0 };
  let visitsPlanned = 0;
  let noOwner = 0;
  let quiet = 0;
  /** Rows with what finds the contract they follow on from, once every row is read. */
  const toLink: { row: WizardRow; self: Known; renews: string }[] = [];
  const links: { self: Known; old: Known; line: number }[] = [];

  /** The customer a row without one means: its contract's by name, else the one with a site of that name, else the one of that name. */
  const customerOf = (name: string): { id: string } | { why: string } => {
    const base = termlessName(name);
    const from = new Set(known.filter((k) => termlessName(k.name) === base).map((k) => k.customerId));
    if (!from.size) for (const s of sites) if (termlessName(s.name) === base) from.add(s.customerId!);
    if (!from.size) {
      const m = matchCustomer(customers, name);
      if (m && "found" in m) from.add(m.found.id);
    }
    if (from.size === 1) return { id: [...from][0] };
    return { why: from.size ? `Not clear whose contract this is: ${[...from].map((id) => customerName.get(id)).join(" or ")}. Fill in the Customer column.` : "Not clear whose contract this is. Fill in the Customer column." };
  };

  const rows = table.rows.map(({ line, cells: c }): WizardRow => {
    const label = [c.contractNo, c.name].filter(Boolean).join(" · ").slice(0, 300) || "(no name)";
    const skip = (why: string): WizardRow => {
      counts.SKIP++;
      return { line, label, existing: true, errors: [], state: "SKIP", note: why, apply: async () => {} };
    };
    if (!c.contractNo && !c.name) return skip("The row has no contract number and no name.");
    const start = c.start ? readDay(c.start) : null;
    const end = c.end ? readDay(c.end) : null;
    if (c.start && !start) return skip(`The start date "${c.start.slice(0, 40)}" is not a date.`);
    if (c.end && !end) return skip(`The end date "${c.end.slice(0, 40)}" is not a date.`);
    const kind = c.kind ? readKind(c.kind) : null;
    if (c.kind && !kind) return skip(`The type "${c.kind.slice(0, 60)}" is not known. Use AMC, CAMC, O&M, Warranty or Other.`);
    const value = c.value ? readAmount(c.value) : null;
    if (c.value && value === null) return skip(`The value "${c.value.slice(0, 40)}" is not an amount.`);
    const gst = c.gst ? Number(c.gst.replace(/%/g, "").trim()) : null;
    if (gst !== null && !(gst >= 0 && gst <= 100)) return skip(`The GST "${c.gst.slice(0, 40)}" is not a percentage.`);
    // Excel keeps 18% as 0.18.
    const gstRate = gst === null ? null : gst > 0 && gst < 1 ? Math.round(gst * 10_000) / 100 : gst;
    const billing = c.billing ? readBilling(c.billing) : null;
    if (c.billing && !billing) return skip(`The billing "${c.billing.slice(0, 60)}" is not known.`);
    const bill = c.bill ? readAmount(c.bill) : null;
    const visits = c.visits ? readVisits(c.visits) : null;
    if (c.visits && visits === null) return skip(`The visits "${c.visits.slice(0, 60)}" are not known. Use Monthly, Quarterly, Half-yearly, Yearly or None.`);
    const owner = c.owner ? technician(c.owner) : null;
    if (c.owner && !owner) return skip(`No technician called ${c.owner.slice(0, 100)}.`);
    if (c.contactEmail && !EMAIL.test(c.contactEmail)) return skip(`The contact's mail address "${c.contactEmail.slice(0, 80)}" is not one address.`);
    // "24" or "24 cameras".
    const cameras = c.cameras ? Number(/^(\d{1,6})(?![\d.,])/.exec(c.cameras)?.[1] ?? NaN) : null;
    if (cameras !== null && Number.isNaN(cameras)) return skip(`The cameras "${c.cameras.slice(0, 40)}" are not a number.`);

    // Whose contract, and is it one the desk has?
    let customerId: string | null = null;
    if (c.customer) {
      const m = matchCustomer(customers, c.customer);
      if (!m) return skip(`No customer called ${c.customer.slice(0, 200)}. Import the customers first.`);
      if ("unclear" in m) return skip(`Not clear which customer this is: ${m.unclear.map((x) => x.name).join(" or ")}.`);
      customerId = m.found.id;
    }
    const no = numberKey(c.contractNo);
    let match: Known | undefined;
    if (no) {
      const numbered = known.filter((k) => k.no === no);
      const mine = customerId ? numbered.filter((k) => k.customerId === customerId) : numbered;
      if (mine.length > 1) return skip(`${mine.map((k) => k.ref).join(" and ")} both have the number ${c.contractNo}.`);
      if (!mine.length && numbered.length) return skip(`The number ${c.contractNo} is ${numbered[0].ref}, a contract of ${customerName.get(numbered[0].customerId)}.`);
      match = mine[0];
    }
    if (!customerId) {
      if (match) customerId = match.customerId;
      else {
        const found = customerOf(c.name);
        if ("why" in found) return skip(found.why);
        customerId = found.id;
      }
    }
    const theirs = known.filter((k) => k.customerId === customerId);
    if (!match && start) {
      const alike = theirs.filter((k) => nameKey(k.name) === nameKey(c.name) && k.start.getTime() === start.getTime());
      // Without a number the name and the first day say which contract it is; with another number they only raise the doubt.
      if (alike.length && (!no || alike.some((k) => !k.no))) match = alike.find((k) => !no || !k.no);
      else {
        const doubt = alike.find((k) => k.id && !numbersInFile.has(k.no));
        if (doubt) return skip(`Looks like ${doubt.ref}, which has another number: the same name and first day. Put the number right in the file or on the contract.`);
      }
    }
    if (match && taken.has(match)) return skip(`The same contract as on line ${taken.get(match)}.`);

    // Where the work is done.
    const mySites = sites.filter((s) => s.customerId === customerId);
    let allSites = false;
    let siteIds: string[] = [];
    if (/^all( sites)?$/i.test(c.site)) allSites = true;
    else if (c.site) {
      const whole = mySites.find((s) => nameKey(s.name) === nameKey(c.site));
      for (const name of whole ? [c.site] : c.site.split(";").filter((s) => s.trim())) {
        const s = mySites.find((x) => nameKey(x.name) === nameKey(name));
        if (!s) return skip(`${customerName.get(customerId)} has no site called ${name.trim().slice(0, 200)}. Import the sites first.`);
        siteIds.push(s.id);
      }
    } else if (!match) {
      const base = termlessName(c.name);
      const before = theirs.filter((k) => termlessName(k.name) === base).sort((a, b) => b.start.getTime() - a.start.getTime())[0];
      const named = mySites.filter((s) => termlessName(s.name) === base);
      if (before) [allSites, siteIds] = [before.allSites, before.siteIds];
      else if (named.length === 1) siteIds = [named[0].id];
      else if (mySites.length === 1) siteIds = [mySites[0].id];
      else return skip(`${customerName.get(customerId)} has ${mySites.length} sites. Fill in the Site column.`);
    }
    if (new Set(siteIds).size !== siteIds.length) siteIds = [...new Set(siteIds)];

    const notes: string[] = [];
    const billingNotes = [billing?.note, bill ? `Each bill: ₹ ${rupees(bill)} before tax.` : ""].filter(Boolean).join(" ");
    const cut = (s: string, max = 4000) => s.trim().slice(0, max).trim();
    const details = { ...(c.address ? { address: cut(c.address, 500) } : {}), ...(c.siteContact ? { contact: cut(c.siteContact, 200) } : {}) };
    // An address is one site's: with several, nobody can tell whose it is.
    const place = siteIds.length ? siteIds : !allSites && match && !match.allSites ? match.siteIds : [];
    const at = place.length === 1 ? place[0] : null;
    const lost = !at && (c.address || c.siteContact) ? " The address is not read: the row does not name one site." : "";

    if (!match) {
      const customer = customers.find((x) => x.id === customerId)!;
      if (!customer.isActive) return skip(`${customer.name} is switched off.`);
      if (!c.name) return skip("A new contract needs a name.");
      if (!start || !end) return skip(!start && !end ? "The start and the end date are missing." : !start ? "The start date is missing." : "The end date is missing.");
      if (end.getTime() < start.getTime()) return skip("It ends before it starts.");
      if (!kind) return skip("The type is missing: AMC, CAMC, O&M, Warranty or Other.");
      const running = end.getTime() + DAY_MS > now.getTime();
      const firstVisitOn = running && visits ? nextVisit(start, end, visits, now) : null;
      const input: ServiceContractInput = {
        name: cut(c.name, 200),
        kind,
        customerRef: cut(c.customerRef, 200),
        customerId,
        description: cut(c.description),
        startDate: start,
        endDate: end,
        value,
        billing: billing?.billing ?? null,
        visitsPerYear: visits && firstVisitOn ? Math.round(12 / VISIT_FREQUENCY[visits].months) : 0,
        allSites,
        siteIds,
        slaIds: [],
        ownerId: owner?.id ?? null,
        notifyDaysBefore: REMIND_DAYS,
        contractNo: cut(c.contractNo, 100),
        contactName: cut(c.contactName, 200),
        contactEmail: c.contactEmail,
        contactPhone: cut(c.contactPhone, 60),
        visitFrequency: visits && firstVisitOn ? visits : null,
        firstVisitOn,
        visitTeam: cut(c.engineer, 200),
        gstRate,
        invoiceTiming: billing?.timing ?? null,
        billingNotes,
        renewalNotes: cut(c.renewalNotes),
        siteDetails: at ? { [at]: details } : {},
        assets: cameras ? [{ system: "CCTV", item: "Cameras", quantity: cameras }] : [],
      };
      const self: Known = { id: null, ref: c.contractNo || c.name, no, name: input.name, customerId, siteIds, allSites, start, end, renewed: false, follows: false };
      known.push(self);
      taken.set(self, line);
      counts.ADD++;
      if (!owner) noOwner++;
      notes.push(`${customerName.get(customerId)}, ${allSites ? "all its sites" : siteIds.map((id) => siteName.get(id)).join(", ")}, ${isoDay(start)} to ${isoDay(end)}.`);
      if (firstVisitOn) {
        visitsPlanned++;
        notes.push(`Visits ${VISIT_FREQUENCY[visits as VisitFrequency].label.toLowerCase()} from ${isoDay(firstVisitOn)}.`);
      }
      if (running && start.getTime() <= now.getTime() && end.getTime() - now.getTime() <= REMIND_DAYS * DAY_MS) quiet++;
      const row: WizardRow = { line, label, existing: false, errors: [], state: "ADD", note: notes.join(" ") + lost, apply: async (tx) => save(tx, line, self, input) };
      toLink.push({ row, self, renews: c.renews });
      return row;
    }

    // One the desk has: only what is filled in and differs is changed.
    taken.set(match, line);
    const current = contracts.find((x) => x.id === match.id)!;
    const input = asInput(current);
    const change = (what: string, set: Partial<ServiceContractInput>) => {
      Object.assign(input, set);
      notes.push(what);
    };
    const differs = (written: string, has: string | null, max?: number) => Boolean(written) && cut(written, max) !== (has ?? "");
    if (differs(c.contractNo, current.contractNo, 100) && !current.contractNo) change("number", { contractNo: cut(c.contractNo, 100) });
    if (differs(c.name, current.name, 200)) change("name", { name: cut(c.name, 200) });
    if (kind && kind !== current.kind) change("type", { kind });
    if (differs(c.customerRef, current.customerRef, 200)) change("PO number", { customerRef: cut(c.customerRef, 200) });
    if (start && start.getTime() !== current.startDate.getTime()) change("start date", { startDate: start });
    if (end && end.getTime() !== current.endDate.getTime()) change("end date", { endDate: end });
    if (input.endDate.getTime() < input.startDate.getTime()) return skip("It would end before it starts.");
    if (value !== null && value !== (current.value?.toNumber() ?? null)) change("value", { value });
    if (gstRate !== null && gstRate !== (current.gstRate?.toNumber() ?? null)) change("GST", { gstRate });
    if (billing && (billing.billing !== current.billing || (billing.timing && billing.timing !== current.invoiceTiming))) change("billing", { billing: billing.billing, ...(billing.timing ? { invoiceTiming: billing.timing } : {}) });
    if (differs(billingNotes, current.billingNotes)) change("billing notes", { billingNotes });
    if (differs(c.engineer, current.visitTeam, 200)) change("engineer", { visitTeam: cut(c.engineer, 200) });
    if (owner && owner.id !== current.ownerId) change("owner", { ownerId: owner.id });
    if (differs(c.contactName, current.contactName, 200)) change("contact name", { contactName: cut(c.contactName, 200) });
    if (differs(c.contactEmail, current.contactEmail)) change("contact mail", { contactEmail: c.contactEmail });
    if (differs(c.contactPhone, current.contactPhone, 60)) change("contact phone", { contactPhone: cut(c.contactPhone, 60) });
    if (differs(c.description, current.description)) change("description", { description: cut(c.description) });
    if (differs(c.renewalNotes, current.renewalNotes)) change("renewal notes", { renewalNotes: cut(c.renewalNotes) });
    if (visits && visits !== current.visitFrequency && input.endDate.getTime() > now.getTime()) {
      const first = nextVisit(input.startDate, input.endDate, visits, now);
      if (first) change(`visits (${VISIT_FREQUENCY[visits].label.toLowerCase()} from ${isoDay(first)})`, { visitFrequency: visits, firstVisitOn: first, visitsPerYear: Math.round(12 / VISIT_FREQUENCY[visits].months) });
    }
    // A first visit outside the new term is planned again from the next one.
    if (current.visitFrequency && current.firstVisitOn && !input.firstVisitOn && (current.firstVisitOn < input.startDate || current.firstVisitOn > input.endDate)) {
      input.firstVisitOn = nextVisit(input.startDate, input.endDate, current.visitFrequency as VisitFrequency, now);
      if (!input.firstVisitOn) input.visitFrequency = null;
    }
    if (allSites && !current.allSites) change("all sites", { allSites: true, siteIds: [] });
    else if (!current.allSites && siteIds.some((id) => !input.siteIds.includes(id))) change("site", { siteIds: [...new Set([...input.siteIds, ...siteIds])] });
    if (at && !input.allSites) {
      const has = current.sites.find((s) => s.siteId === at);
      if (differs(c.address, has?.address ?? null, 500) || differs(c.siteContact, has?.contact ?? null, 200)) change("site address", { siteDetails: { [at]: { address: has?.address, contact: has?.contact, ...details } } });
    }
    if (cameras && !current._count.assets) change("cameras", { assets: [{ system: "CCTV", item: "Cameras", quantity: cameras }] });

    Object.assign(match, { name: input.name, start: input.startDate, end: input.endDate });
    const self = match;
    const changed = notes.length > 0;
    counts[changed ? "UPDATE" : "SAME"]++;
    const row: WizardRow = {
      line,
      label,
      existing: true,
      errors: [],
      state: changed ? "UPDATE" : "SAME",
      note: (changed ? `${self.ref}: ${notes.join(", ")}.` : `${self.ref}.`) + lost,
      apply: async (tx) => (changed ? save(tx, line, self, input) : tie(tx)),
    };
    toLink.push({ row, self, renews: c.renews });
    return row;
  });

  // Which contract each one follows on from: the one the row names, else the only one that fits.
  const nearest = new Map<Known, Known>();
  for (const { self, renews } of toLink) {
    if (self.follows || renews) continue;
    const base = termlessName(self.name);
    const gap = (k: Known) => Math.abs(self.start.getTime() - k.end.getTime());
    const fits = known
      .filter((k) => k !== self && !k.renewed && k.customerId === self.customerId && termlessName(k.name) === base && k.start.getTime() < self.start.getTime() && k.end.getTime() < self.end.getTime() && gap(k) <= RENEWAL_GAP_DAYS * DAY_MS)
      .sort((a, b) => gap(a) - gap(b));
    if (fits.length === 1 || (fits.length > 1 && gap(fits[0]) < gap(fits[1]))) nearest.set(self, fits[0]);
  }
  const wanted = [...nearest.values()];
  for (const { row, self, renews } of toLink) {
    if (self.follows) continue;
    let old: Known | undefined;
    if (renews) {
      old = known.find((k) => k !== self && k.no === numberKey(renews) && k.customerId === self.customerId);
      if (!old) row.note = `${row.note} The contract ${renews} it renews was not found.`;
      else if (old.renewed || old.start.getTime() >= self.start.getTime()) {
        row.note = `${row.note} ${old.renewed ? `${old.ref} is renewed already.` : `${old.ref} did not start before it.`}`;
        old = undefined;
      }
    } else {
      // One that two contracts would follow on from is left to a person.
      const fit = nearest.get(self);
      if (fit && wanted.filter((k) => k === fit).length === 1) old = fit;
    }
    if (!old || old.renewed) continue;
    old.renewed = true;
    self.follows = true;
    links.push({ self, old, line: row.line });
    row.note = `${row.note} Follows on from ${old.ref}.`;
    if (row.state === "SAME") {
      row.state = "UPDATE";
      counts.SAME--;
      counts.UPDATE++;
    }
  }

  /** Ties what can be tied by now: the earlier contract may be on a later line. */
  async function tie(tx: Tx) {
    for (const l of links.filter((x) => x.self.id && x.old.id)) {
      const why = await linkRenewal(tx, actorId, l.self.id!, l.old.id!);
      if (why) throw new ImportStop(`Line ${l.line}: ${why}`);
      links.splice(links.indexOf(l), 1);
    }
  }
  async function save(tx: Tx, line: number, self: Known, input: ServiceContractInput) {
    const saved = await saveServiceContract(actorId, self.id, input, tx);
    if ("error" in saved) throw new ImportStop(`Line ${line}: ${Object.values(saved.fieldErrors).flat().join(" ") || saved.error}`);
    self.id = saved.id;
    await holdReminders(tx, saved.id, now);
    await tie(tx);
  }

  const s = (n: number, one: string) => `${n} ${one}${n === 1 ? "" : "s"}`;
  return {
    rows,
    sheet: table.sheet,
    unread: table.unread,
    summary: [
      `${s(counts.ADD, "new contract")}, ${counts.UPDATE} changed, ${counts.SAME} without a change, ${counts.SKIP} left out.`,
      ...(links.length ? [`${s(links.length, "contract")} ${links.length === 1 ? "is" : "are"} tied to the one before.`] : []),
      ...(noOwner ? [`${s(noOwner, "new contract")} without an owner in the file ${noOwner === 1 ? "goes" : "go"} to the customer's account manager, else to you.`] : []),
      ...(visitsPlanned ? [`Visits are planned for ${s(visitsPlanned, "contract")}, from today on.`] : []),
      `No mail is sent.${quiet ? ` ${s(quiet, "new contract")} ending within ${REMIND_DAYS} days will show as Ending soon without a mail.` : ""}`,
    ],
  };
}
