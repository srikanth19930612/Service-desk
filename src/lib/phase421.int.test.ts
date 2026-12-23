// Phase 421: customers. A customer has mail domains and sites; people are tied to it by their mail
// domain, requests take their requester's customer (else their site's), and rules can test it.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { customerIdForEmail, customersFromSites, deleteCustomer, giveDomain, linkPeople, linkPreview, looseDomains, saveCustomer, sitesWithoutCustomer } from "@/lib/customers/service";
import { db } from "@/lib/db";
import { evaluateCriteria } from "@/lib/requests/criteria";
import { createRequest, updateRequest, type Actor } from "@/lib/requests/service";

const MARK = "p421.int.test";
const P = "INTP421 ";
let admin: Actor;

async function cleanup() {
  const users = await db.user.findMany({ where: { OR: [{ email: { endsWith: `.${MARK}` } }, { email: { endsWith: `@${MARK}` } }] }, select: { id: true } });
  const uids = users.map((u) => u.id);
  const reqs = await db.request.findMany({ where: { subject: { startsWith: P } }, select: { id: true } });
  const rids = reqs.map((r) => r.id);
  const customers = await db.customer.findMany({ where: { name: { startsWith: P } }, select: { id: true } });
  const cids = customers.map((c) => c.id);
  await db.auditLog.deleteMany({ where: { OR: [{ entityId: { in: [...rids, ...cids] } }, { actorId: { in: uids } }] } });
  await db.emailMessage.deleteMany({ where: { entityId: { in: rids } } });
  await db.request.deleteMany({ where: { id: { in: rids } } });
  await db.notification.deleteMany({ where: { userId: { in: uids } } });
  await db.user.deleteMany({ where: { id: { in: uids } } });
  await db.customer.deleteMany({ where: { id: { in: cids } } });
  await db.site.deleteMany({ where: { name: { startsWith: P } } });
  await db.businessRule.deleteMany({ where: { name: { startsWith: P } } });
  await db.technicianGroup.deleteMany({ where: { name: { startsWith: P } } });
}

beforeAll(async () => {
  await cleanup();
  const u = await db.user.create({ data: { email: `admin@${MARK}`, name: "P421 Admin", userType: "TECHNICIAN" } });
  admin = { id: u.id, name: u.name, type: "user" };
});

afterAll(async () => {
  await cleanup();
  await db.$disconnect();
});

const person = (local: string, domain: string, extra: object = {}) => db.user.create({ data: { email: `${local}@${domain}.${MARK}`, name: `P421 ${local}`, ...extra } });
const customer = async (name: string, domains: string[] = [], siteIds: string[] = []) => {
  const r = await saveCustomer(admin.id!, null, { name: `${P}${name}`, isActive: true, domains: domains.map((d) => `${d}.${MARK}`), siteIds });
  if ("error" in r) throw new Error(JSON.stringify(r.fieldErrors));
  return r.id;
};
const raise = (subject: string, requesterId: string, extra: object = {}) => createRequest({ kind: "INCIDENT", subject: `${P}${subject}`, requesterId, ...extra } as never, admin, { source: "console" });

describe("a customer's details, domains and sites", () => {
  it("are saved together, and a domain or a site belongs to one customer only", async () => {
    const site = await db.site.create({ data: { name: `${P}Plant` } });
    const a = await customer("Acme", ["acme", "acme-mail"], [site.id]);
    expect((await db.customerDomain.findMany({ where: { customerId: a }, orderBy: { domain: "asc" } })).map((d) => d.domain)).toEqual([`acme-mail.${MARK}`, `acme.${MARK}`]);
    expect((await db.site.findUniqueOrThrow({ where: { id: site.id } })).customerId).toBe(a);

    // Another customer cannot take the domain or the site.
    expect(await saveCustomer(admin.id!, null, { name: `${P}Beta`, isActive: true, domains: [`acme.${MARK}`], siteIds: [] })).toMatchObject({ fieldErrors: { domains: [expect.stringContaining("already belongs to")] } });
    expect(await saveCustomer(admin.id!, null, { name: `${P}Beta`, isActive: true, domains: [], siteIds: [site.id] })).toMatchObject({ fieldErrors: { siteIds: [expect.stringContaining("Take it off that customer first")] } });
    expect(await saveCustomer(admin.id!, null, { name: `${P}acme`.replace("acme", "Acme"), isActive: true, domains: [], siteIds: [] })).toMatchObject({ fieldErrors: { name: ["Another customer has this name."] } });
    expect(await saveCustomer(admin.id!, null, { name: `${P}Gmail`, isActive: true, domains: ["gmail.com"], siteIds: [] })).toMatchObject({ fieldErrors: { domains: [expect.stringContaining("public mail service")] } });

    // Saved again with one domain and no site: the others are taken off.
    expect(await saveCustomer(admin.id!, a, { name: `${P}Acme`, code: "ACM", isActive: true, domains: [`acme.${MARK}`], siteIds: [] })).toEqual({ ok: true, id: a });
    expect(await db.customerDomain.count({ where: { customerId: a } })).toBe(1);
    expect((await db.site.findUniqueOrThrow({ where: { id: site.id } })).customerId).toBeNull();
    expect(await db.auditLog.count({ where: { entityType: "Customer", entityId: a } })).toBe(2);
  });

  it("is found by a mail address: the nearest domain of an active customer", async () => {
    const parent = await customer("Parent", ["group"]);
    const child = await customer("Child", ["plant.group"]);
    expect(await customerIdForEmail(db, `someone@group.${MARK}`)).toBe(parent);
    expect(await customerIdForEmail(db, `someone@mail.group.${MARK}`)).toBe(parent);
    expect(await customerIdForEmail(db, `someone@plant.group.${MARK}`)).toBe(child);
    expect(await customerIdForEmail(db, `someone@elsewhere.${MARK}`)).toBeNull();
    expect(await customerIdForEmail(db, "not an address")).toBeNull();
    await db.customer.update({ where: { id: child }, data: { isActive: false } });
    expect(await customerIdForEmail(db, `someone@plant.group.${MARK}`)).toBe(parent);
  });
});

describe("a request's customer", () => {
  it("is its requester's, else its site's, and follows a new requester", async () => {
    const site = await db.site.create({ data: { name: `${P}Depot` } });
    const viaSite = await customer("Depot owner", [], [site.id]);
    const own = await customer("Requester owner", ["owner"]);
    const withCustomer = await person("asha", "owner", { customerId: own });
    const atSite = await person("ravi", "nowhere", { siteId: site.id });
    const nobody = await person("lee", "nowhere");

    const r1 = await raise("Own", withCustomer.id);
    expect((await db.request.findUniqueOrThrow({ where: { id: r1.id } })).customerId).toBe(own);
    const r2 = await raise("By site", atSite.id);
    expect((await db.request.findUniqueOrThrow({ where: { id: r2.id } })).customerId).toBe(viaSite);
    const r3 = await raise("None", nobody.id);
    expect((await db.request.findUniqueOrThrow({ where: { id: r3.id } })).customerId).toBeNull();

    // A new requester brings their customer, and the history says so.
    await updateRequest(r3.id, { requesterId: withCustomer.id }, admin);
    expect((await db.request.findUniqueOrThrow({ where: { id: r3.id } })).customerId).toBe(own);
    const entry = await db.auditLog.findFirstOrThrow({ where: { entityType: "Request", entityId: r3.id, action: "request.updated" }, orderBy: { createdAt: "desc" } });
    expect(JSON.stringify(entry.changes)).toContain(`"label":"Customer"`);
    expect(JSON.stringify(entry.changes)).toContain(`${P}Requester owner`);

    // A condition can test it.
    const criteria = { match: "all" as const, conditions: [{ field: "customerId" as const, operator: "is" as const, value: [own] }] };
    expect(evaluateCriteria(criteria as never, { customerId: own } as never)).toBe(true);
    expect(evaluateCriteria(criteria as never, { customerId: viaSite } as never)).toBe(false);
    expect(evaluateCriteria(criteria as never, { customerId: null } as never)).toBe(false);
  });
});

describe("routing by customer", () => {
  it("a rule sends a customer's requests to its region's group, and no one else's", async () => {
    const group = await db.technicianGroup.create({ data: { name: `${P}North region` } });
    const routed = await customer("Routed", ["routed"]);
    const other = await customer("Unrouted", ["unrouted"]);
    await db.businessRule.create({
      data: {
        name: `${P}north`,
        onCreate: true,
        criteria: { match: "all", conditions: [{ field: "customerId", operator: "is", value: [routed] }] },
        actions: [{ type: "set", field: "groupId", value: group.id }],
      },
    });
    // The person is tied to the customer by their address alone, as mail from a new sender is.
    const theirs = await person("mira", "routed", { customerId: await customerIdForEmail(db, `mira@routed.${MARK}`) });
    const notTheirs = await person("omar", "unrouted", { customerId: await customerIdForEmail(db, `omar@unrouted.${MARK}`) });
    expect(theirs.customerId).toBe(routed);
    expect(notTheirs.customerId).toBe(other);
    const a = await raise("Routed", theirs.id);
    const b = await raise("Not routed", notTheirs.id);
    expect((await db.request.findUniqueOrThrow({ where: { id: a.id } })).groupId).toBe(group.id);
    expect((await db.request.findUniqueOrThrow({ where: { id: b.id } })).groupId).toBeNull();
  });
});

describe("tying people to a customer by mail domain", () => {
  it("links requesters without a customer and marks their requests, leaving the rest alone", async () => {
    const other = await customer("Other");
    const one = await person("one", "link");
    const two = await person("two", "mail.link");
    const taken = await person("taken", "link", { customerId: other });
    const technician = await person("tech", "link", { userType: "TECHNICIAN" });
    const r1 = await raise("Link one", one.id);
    const r2 = await raise("Link taken", taken.id);
    const before = (await db.request.findUniqueOrThrow({ where: { id: r1.id } })).updatedAt;

    const c = await customer("Linker", ["link"]);
    expect(await linkPreview(c)).toEqual({ people: 2, requests: 1 });
    expect(await linkPeople(admin.id!, c)).toEqual({ people: 2, requests: 1 });
    expect((await db.user.findUniqueOrThrow({ where: { id: one.id } })).customerId).toBe(c);
    expect((await db.user.findUniqueOrThrow({ where: { id: two.id } })).customerId).toBe(c);
    expect((await db.user.findUniqueOrThrow({ where: { id: taken.id } })).customerId).toBe(other);
    expect((await db.user.findUniqueOrThrow({ where: { id: technician.id } })).customerId).toBeNull();
    const marked = await db.request.findUniqueOrThrow({ where: { id: r1.id } });
    expect(marked.customerId).toBe(c);
    // The request's "last updated" is not touched.
    expect(marked.updatedAt.getTime()).toBe(before.getTime());
    expect((await db.request.findUniqueOrThrow({ where: { id: r2.id } })).customerId).toBe(other);
    // Done once: nothing left.
    expect(await linkPeople(admin.id!, c)).toEqual({ people: 0, requests: 0 });
    expect(await db.auditLog.count({ where: { entityType: "Customer", entityId: c, action: "customer.people_linked" } })).toBe(1);

    // With people or requests it cannot be deleted; an empty one can.
    expect(await deleteCustomer(admin.id!, c)).toEqual({ error: expect.stringContaining("Switch it off instead") });
    const empty = await customer("Empty");
    expect(await deleteCustomer(admin.id!, empty)).toEqual({ ok: true });
    expect(await db.customer.findUnique({ where: { id: empty } })).toBeNull();
  });

  it("lists the mail domains nobody has, and gives one to a customer", async () => {
    await person("a", "loose");
    const b = await person("b", "loose");
    await raise("Loose", b.id);
    const mine = (await looseDomains(5000)).find((d) => d.domain === `loose.${MARK}`);
    expect(mine).toEqual({ domain: `loose.${MARK}`, people: 2, requests: 1, isPublic: false, refusal: null });

    const c = await customer("Taker");
    expect(await giveDomain(admin.id!, c, `loose.${MARK}`)).toEqual({ ok: true, people: 2, requests: 1 });
    expect((await looseDomains(5000)).some((d) => d.domain === `loose.${MARK}`)).toBe(false);
    expect(await giveDomain(admin.id!, await customer("Second"), `loose.${MARK}`)).toEqual({ error: expect.stringContaining("already belongs to") });
    expect(await giveDomain(admin.id!, c, "gmail.com")).toEqual({ error: expect.stringContaining("public mail service") });
    expect(await giveDomain(admin.id!, c, "not a domain")).toEqual({ error: "That is not a mail domain." });
    expect(await saveCustomer(admin.id!, c, { name: `${P}Taker`, isActive: true, domains: ["Not A Domain"], siteIds: [] })).toMatchObject({ fieldErrors: { domains: [expect.stringContaining("Not a mail domain")] } });
  });
});

describe("making customers from sites", () => {
  it("makes one for each site, or joins the customer of the same name, and gives it the site's people and requests", async () => {
    const fresh = await db.site.create({ data: { name: `${P}Fresh site`, description: "North yard" } });
    const named = await db.site.create({ data: { name: `${P}Named site` } });
    const existing = await customer("Named site");
    const worker = await person("worker", "site-people", { siteId: fresh.id });
    const r = await raise("At the site", worker.id, { siteId: fresh.id });
    // Raised before any customer existed.
    expect((await db.request.findUniqueOrThrow({ where: { id: r.id } })).customerId).toBeNull();

    const listed = (await sitesWithoutCustomer()).filter((s) => s.name.startsWith(P));
    expect(listed.find((s) => s.id === fresh.id)).toMatchObject({ people: 1, requests: 1, existing: null });
    expect(listed.find((s) => s.id === named.id)).toMatchObject({ existing: `${P}Named site` });

    expect(await customersFromSites(admin.id!, [fresh.id, named.id, fresh.id])).toEqual({ customers: 1, sites: 2, people: 1, requests: 1 });
    const made = await db.customer.findFirstOrThrow({ where: { name: `${P}Fresh site` } });
    expect(made.description).toBe("North yard");
    expect((await db.site.findUniqueOrThrow({ where: { id: fresh.id } })).customerId).toBe(made.id);
    expect((await db.site.findUniqueOrThrow({ where: { id: named.id } })).customerId).toBe(existing);
    expect((await db.user.findUniqueOrThrow({ where: { id: worker.id } })).customerId).toBe(made.id);
    expect((await db.request.findUniqueOrThrow({ where: { id: r.id } })).customerId).toBe(made.id);
    // The site itself is still there, and running it again changes nothing.
    expect(await db.site.count({ where: { id: { in: [fresh.id, named.id] } } })).toBe(2);
    expect(await customersFromSites(admin.id!, [fresh.id, named.id])).toEqual({ customers: 0, sites: 0, people: 0, requests: 0 });
  });
});