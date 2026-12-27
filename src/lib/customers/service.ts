// Phase 421: customers. A customer company has sites, mail domains, people and requests. This is
// the only code that creates or changes customers and that ties people and requests to them.
// Server only; the rules about domains are in ./domains (pure).
import { Prisma } from "@/generated/prisma/client";
import { audit } from "@/lib/audit";
import { db, within } from "@/lib/db";
import { cleanDomain, domainOf, domainRefusal, lookupDomains, PUBLIC_MAIL_DOMAINS } from "./domains";
import { removeLogoFile } from "./look";

type Tx = Prisma.TransactionClient | typeof db;

/** The customer a mail address belongs to by its domain: the nearest domain of an active customer, or none. */
export async function customerIdForEmail(tx: Tx, email: string | null | undefined): Promise<string | null> {
  const domain = domainOf(email);
  if (!domain) return null;
  const order = lookupDomains(domain);
  const rows = await tx.customerDomain.findMany({ where: { domain: { in: order }, customer: { isActive: true } }, select: { domain: true, customerId: true } });
  if (!rows.length) return null;
  return rows.sort((a, b) => order.indexOf(a.domain) - order.indexOf(b.domain))[0].customerId;
}

/** The customer a request is for: its requester's, else its site's. */
export async function requestCustomerId(tx: Tx, requesterCustomerId: string | null | undefined, siteId: string | null | undefined): Promise<string | null> {
  if (requesterCustomerId) return requesterCustomerId;
  if (!siteId) return null;
  return (await tx.site.findUnique({ where: { id: siteId }, select: { customerId: true } }))?.customerId ?? null;
}

/**
 * Phase 490: the active sites these people may pick on a portal form: those of their customers
 * (someone without a customer: the sites that belong to none) and each one's own site.
 */
export async function portalSiteWhere(tx: Tx, userIds: string[]): Promise<Prisma.SiteWhereInput> {
  const people = await tx.user.findMany({ where: { id: { in: userIds } }, select: { siteId: true, customerId: true, site: { select: { customerId: true } } } });
  return { isActive: true, OR: people.flatMap((p) => [{ customerId: p.customerId ?? p.site?.customerId ?? null }, ...(p.siteId ? [{ id: p.siteId }] : [])]) };
}

/**
 * Phase 500: exactly these of the customer's requesters read all of its requests in the portal
 * (their own "Requests they may view"). Someone unticked goes back to the portal setting; a person
 * with another choice of their own keeps it, and nobody outside the customer is touched.
 */
export async function saveCompanyViewers(actorId: string, customerId: string, viewerIds: string[]): Promise<{ changed: number; viewers: number }> {
  return db.$transaction(async (tx) => {
    const people = await tx.user.findMany({ where: { customerId, userType: "REQUESTER", anonymizedAt: null }, select: { id: true, requestViewScope: true } });
    const wanted = new Set(viewerIds);
    let changed = 0;
    for (const p of people) {
      const now = p.requestViewScope === "customer";
      if (now === wanted.has(p.id)) continue;
      const requestViewScope = now ? null : "customer";
      await tx.user.update({ where: { id: p.id }, data: { requestViewScope } });
      await audit({ actorId, action: "update", entityType: "User", entityId: p.id, changes: { requestViewScope, customerId } }, tx);
      changed++;
    }
    return { changed, viewers: people.filter((p) => wanted.has(p.id)).length };
  });
}

export type CustomerInput = {
  name: string;
  code?: string | null;
  description?: string | null;
  isActive: boolean;
  accountManagerId?: string | null;
  /** Clean domains (see parseDomains). */
  domains: string[];
  siteIds: string[];
};
export type CustomerResult = { ok: true; id: string } | { error: string; fieldErrors: Record<string, string[]> };

const refused = (field: string, message: string): CustomerResult => ({ error: "Check the highlighted fields.", fieldErrors: { [field]: [message] } });

/**
 * Creates a customer (id null) or changes one: its details, its mail domains and its sites. Inside
 * a caller's own transaction (`outer`, Phase 460) a refusal writes nothing, but the caller decides
 * whether the rest goes on; a name taken at that very moment is thrown.
 */
export async function saveCustomer(actorId: string, id: string | null, input: CustomerInput, outer?: Prisma.TransactionClient): Promise<CustomerResult> {
  const domains = [...new Set(input.domains)];
  for (const d of domains) {
    if (cleanDomain(d) !== d) return refused("domains", `Not a mail domain: ${d.slice(0, 80)}. Write it like acme.com.`);
    const why = domainRefusal(d);
    if (why) return refused("domains", why);
  }
  const siteIds = [...new Set(input.siteIds)];
  try {
    return await within(outer, async (tx) => {
      if (id && !(await tx.customer.findUnique({ where: { id }, select: { id: true } }))) return refused("name", "This customer no longer exists.");
      const taken = await tx.customerDomain.findFirst({ where: { domain: { in: domains }, ...(id ? { customerId: { not: id } } : {}) }, select: { domain: true, customer: { select: { name: true } } } });
      if (taken) return refused("domains", `${taken.domain} already belongs to ${taken.customer.name}.`);
      if (input.accountManagerId && !(await tx.user.findFirst({ where: { id: input.accountManagerId, userType: "TECHNICIAN", isActive: true }, select: { id: true } }))) {
        return refused("accountManagerId", "Choose one of the technicians.");
      }
      const sites = await tx.site.findMany({ where: { id: { in: siteIds } }, select: { id: true, name: true, customerId: true, customer: { select: { name: true } } } });
      if (sites.length !== siteIds.length) return refused("siteIds", "Choose sites from the list.");
      const elsewhere = sites.find((s) => s.customerId && s.customerId !== id);
      if (elsewhere) return refused("siteIds", `${elsewhere.name} belongs to ${elsewhere.customer?.name}. Take it off that customer first.`);

      const data = { name: input.name.trim(), code: input.code?.trim() || null, description: input.description?.trim() || null, isActive: input.isActive, accountManagerId: input.accountManagerId || null };
      const customer = id ? await tx.customer.update({ where: { id }, data }) : await tx.customer.create({ data });
      await tx.customerDomain.deleteMany({ where: { customerId: customer.id, domain: { notIn: domains } } });
      const have = new Set((await tx.customerDomain.findMany({ where: { customerId: customer.id }, select: { domain: true } })).map((d) => d.domain));
      const fresh = domains.filter((d) => !have.has(d));
      if (fresh.length) await tx.customerDomain.createMany({ data: fresh.map((domain) => ({ customerId: customer.id, domain })) });
      await tx.site.updateMany({ where: { customerId: customer.id, id: { notIn: siteIds } }, data: { customerId: null } });
      if (siteIds.length) await tx.site.updateMany({ where: { id: { in: siteIds } }, data: { customerId: customer.id } });
      await audit({ actorId, action: id ? "update" : "create", entityType: "Customer", entityId: customer.id, changes: { ...data, domains, sites: sites.map((s) => s.name) } }, tx);
      return { ok: true as const, id: customer.id };
    });
  } catch (err) {
    if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002") {
      const target = String((err.meta as { target?: unknown } | undefined)?.target ?? "");
      if (target.includes("code")) return refused("code", "Another customer has this short name.");
      if (target.includes("domain")) return refused("domains", "One of these domains was just given to another customer.");
      return refused("name", "Another customer has this name.");
    }
    throw err;
  }
}

/** Deletes a customer nothing hangs on. One with people or requests is switched off instead. */
export async function deleteCustomer(actorId: string, id: string): Promise<{ ok: true } | { error: string }> {
  const [people, requests] = await Promise.all([db.user.count({ where: { customerId: id } }), db.request.count({ where: { customerId: id } })]);
  if (people || requests) return { error: `This customer has ${people} ${people === 1 ? "person" : "people"} and ${requests} ${requests === 1 ? "request" : "requests"}. Switch it off instead.` };
  // Phase 423: its service contracts are records of what was agreed.
  const contracts = await db.serviceContract.count({ where: { customerId: id } });
  if (contracts) return { error: `This customer has ${contracts} service ${contracts === 1 ? "contract" : "contracts"}. Switch it off instead.` };
  const look = await db.customer.findUnique({ where: { id }, select: { logoKey: true, logoType: true } });
  const gone = await db.customer.deleteMany({ where: { id } });
  if (gone.count) await audit({ actorId, action: "delete", entityType: "Customer", entityId: id });
  if (gone.count && look?.logoKey) await removeLogoFile(look.logoKey, look.logoType);
  return { ok: true };
}

/** Every customer's domains, to find whose a mail domain is without asking the database per person. */
async function domainOwners(tx: Tx): Promise<Map<string, string>> {
  const rows = await tx.customerDomain.findMany({ where: { customer: { isActive: true } }, select: { domain: true, customerId: true } });
  return new Map(rows.map((r) => [r.domain, r.customerId]));
}
const ownerOf = (owners: Map<string, string>, email: string): string | null => {
  const domain = domainOf(email);
  if (!domain) return null;
  for (const d of lookupDomains(domain)) if (owners.has(d)) return owners.get(d)!;
  return null;
};

/** The requesters without a customer whose mail domain is this customer's. */
async function peopleToLink(tx: Tx, customerId: string): Promise<string[]> {
  const mine = await tx.customerDomain.findMany({ where: { customerId }, select: { domain: true } });
  if (!mine.length) return [];
  const owners = await domainOwners(tx);
  const candidates = await tx.user.findMany({
    where: {
      customerId: null,
      userType: "REQUESTER",
      anonymizedAt: null,
      OR: mine.flatMap(({ domain }) => [{ email: { endsWith: `@${domain}`, mode: "insensitive" as const } }, { email: { endsWith: `.${domain}`, mode: "insensitive" as const } }]),
    },
    select: { id: true, email: true },
  });
  // A nearer domain may be another customer's (mail.acme.example against acme.example).
  return candidates.filter((u) => ownerOf(owners, u.email) === customerId).map((u) => u.id);
}

/** Requests of this customer's people (or at its sites) that name no customer yet. */
const REQUESTS_TO_MARK = (customerId: string) => Prisma.sql`
  "customerId" IS NULL AND (
    "requesterId" IN (SELECT id FROM "User" WHERE "customerId" = ${customerId})
    OR "siteId" IN (SELECT id FROM "Site" WHERE "customerId" = ${customerId})
  )`;

/** What "Link people" would change, without changing it. */
export async function linkPreview(customerId: string): Promise<{ people: number; requests: number }> {
  const ids = await peopleToLink(db, customerId);
  const [{ n }] = await db.$queryRaw<{ n: number }[]>`
    SELECT count(*)::int AS n FROM "Request" WHERE "customerId" IS NULL AND (
      "requesterId" IN (SELECT id FROM "User" WHERE "customerId" = ${customerId})
      OR "siteId" IN (SELECT id FROM "Site" WHERE "customerId" = ${customerId})
      OR "requesterId" = ANY(${ids}::text[])
    )`;
  return { people: ids.length, requests: n };
}

/**
 * Ties to a customer the requesters who write from its mail domains and have no customer yet, and
 * marks with it the requests of its people and sites that name no customer. Nothing that already
 * has a customer is changed. The requests' "last updated" is left as it is.
 */
export async function linkPeople(actorId: string, customerId: string): Promise<{ people: number; requests: number }> {
  return db.$transaction(async (tx) => {
    const ids = await peopleToLink(tx, customerId);
    if (ids.length) await tx.user.updateMany({ where: { id: { in: ids }, customerId: null }, data: { customerId } });
    const requests = await tx.$executeRaw`UPDATE "Request" SET "customerId" = ${customerId} WHERE ${REQUESTS_TO_MARK(customerId)}`;
    if (ids.length || requests) await audit({ actorId, action: "customer.people_linked", entityType: "Customer", entityId: customerId, changes: { people: ids.length, requests } }, tx);
    return { people: ids.length, requests };
  });
}

export type LooseDomain = { domain: string; people: number; requests: number; isPublic: boolean; refusal: string | null };

/**
 * The mail domains of requesters who have no customer, with how many people and requests each
 * has, most people first: what is left to give to a customer. A domain an active customer already
 * has (its people only wait for "Link people") is left out.
 */
export async function looseDomains(limit = 300): Promise<LooseDomain[]> {
  const rows = await db.$queryRaw<{ domain: string; people: number; requests: number }[]>`
    SELECT d.domain, d.people, COALESCE(q.requests, 0)::int AS requests
    FROM (
      SELECT lower(split_part(email, '@', 2)) AS domain, count(*)::int AS people
      FROM "User" WHERE "customerId" IS NULL AND "userType" = 'REQUESTER' AND "anonymizedAt" IS NULL AND position('@' in email) > 1
      GROUP BY 1
    ) d
    LEFT JOIN (
      SELECT lower(split_part(u.email, '@', 2)) AS domain, count(*)::int AS requests
      FROM "Request" r JOIN "User" u ON u.id = r."requesterId"
      WHERE u."customerId" IS NULL AND u."userType" = 'REQUESTER' AND u."anonymizedAt" IS NULL AND r."isDeleted" = false
      GROUP BY 1
    ) q ON q.domain = d.domain
    WHERE d.domain <> ''
    ORDER BY d.people DESC, d.domain
    LIMIT ${limit}`;
  const owners = await domainOwners(db);
  return rows
    .filter((r) => !lookupDomains(r.domain).some((d) => owners.has(d)))
    .map((r) => ({ ...r, isPublic: PUBLIC_MAIL_DOMAINS.has(r.domain), refusal: domainRefusal(r.domain) }));
}

/** Gives a mail domain to a customer and ties its people and their requests to it. */
export async function giveDomain(actorId: string, customerId: string, given: string): Promise<{ ok: true; people: number; requests: number } | { error: string }> {
  const domain = cleanDomain(given);
  if (!domain) return { error: "That is not a mail domain." };
  const why = domainRefusal(domain);
  if (why) return { error: why };
  const customer = await db.customer.findUnique({ where: { id: customerId }, select: { id: true, isActive: true } });
  if (!customer?.isActive) return { error: "Choose an active customer." };
  const taken = await db.customerDomain.findUnique({ where: { domain }, select: { customerId: true, customer: { select: { name: true } } } });
  if (taken && taken.customerId !== customerId) return { error: `${domain} already belongs to ${taken.customer.name}.` };
  if (!taken) {
    await db.customerDomain.create({ data: { customerId, domain } });
    await audit({ actorId, action: "customer.domain_added", entityType: "Customer", entityId: customerId, changes: { domain } });
  }
  return { ok: true, ...(await linkPeople(actorId, customerId)) };
}

export type SiteToConvert = { id: string; name: string; people: number; requests: number; existing: string | null };

/** The sites that belong to no customer yet, with what a customer made from each would take over. */
export async function sitesWithoutCustomer(): Promise<SiteToConvert[]> {
  const sites = await db.site.findMany({
    where: { customerId: null },
    orderBy: { name: "asc" },
    select: { id: true, name: true, _count: { select: { users: { where: { userType: "REQUESTER", customerId: null } }, requests: { where: { customerId: null } } } } },
  });
  const named = await db.customer.findMany({ where: { name: { in: sites.map((s) => s.name), mode: "insensitive" } }, select: { name: true } });
  const byName = new Map(named.map((c) => [c.name.toLowerCase(), c.name]));
  return sites.map((s) => ({ id: s.id, name: s.name, people: s._count.users, requests: s._count.requests, existing: byName.get(s.name.toLowerCase()) ?? null }));
}

/** Gives a customer the requesters of a site that is now its own, and their requests, where they have no customer. */
export async function joinSite(tx: Prisma.TransactionClient, actorId: string, customerId: string, site: { id: string; name: string }): Promise<{ people: number; requests: number }> {
  const people = await tx.user.updateMany({ where: { siteId: site.id, customerId: null, userType: "REQUESTER" }, data: { customerId } });
  const requests = await tx.$executeRaw`UPDATE "Request" SET "customerId" = ${customerId} WHERE ${REQUESTS_TO_MARK(customerId)}`;
  await audit({ actorId, action: "customer.from_site", entityType: "Customer", entityId: customerId, changes: { site: site.name, people: people.count, requests } }, tx);
  return { people: people.count, requests };
}

/**
 * Makes a customer from each chosen site that has none (or joins the site to the customer of the
 * same name), and gives that customer the site's requesters and requests that have no customer.
 * The sites stay as they are: a customer has sites, it does not replace them.
 */
export async function customersFromSites(actorId: string, siteIds: string[]): Promise<{ customers: number; sites: number; people: number; requests: number }> {
  const total = { customers: 0, sites: 0, people: 0, requests: 0 };
  for (const siteId of [...new Set(siteIds)]) {
    await db.$transaction(async (tx) => {
      const site = await tx.site.findFirst({ where: { id: siteId, customerId: null }, select: { id: true, name: true, description: true, isActive: true } });
      if (!site) return;
      let customer = await tx.customer.findFirst({ where: { name: { equals: site.name, mode: "insensitive" } }, select: { id: true } });
      if (!customer) {
        customer = await tx.customer.create({ data: { name: site.name, description: site.description, isActive: site.isActive }, select: { id: true } });
        total.customers++;
      }
      await tx.site.update({ where: { id: site.id }, data: { customerId: customer.id } });
      const { people, requests } = await joinSite(tx, actorId, customer.id, site);
      total.sites++;
      total.people += people;
      total.requests += requests;
    });
  }
  return total;
}