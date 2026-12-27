// Phase 501: what e2e/phase501.spec.ts needs in the database. Run through tsx, like e2e/db-tasks.ts.
//
// Usage: tsx e2e/p501-tasks.ts on RUN | off
//
// "on RUN": two customers, each with a service contract; the E2E requester belongs to the first and
// reads all of its requests. The first contract's private fields all hold the word PRIVATE. The
// Contracts tab is off. Prints what it made after "P501 ". "off": removes everything named
// "E2E P501" and unticks the tab.
import "dotenv/config";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient, type Prisma } from "../src/generated/prisma/client";
import { E2E_ADMIN_EMAIL, E2E_REQUESTER_EMAIL } from "./fixtures";

const db = new PrismaClient({ adapter: new PrismaPg({ connectionString: process.env.DATABASE_URL! }) });
const NAME = "E2E P501";
const DAY = 86_400_000;

async function off() {
  const row = await db.setting.findUnique({ where: { key: "portal" } });
  const value = (row?.value ?? {}) as { navTabs?: unknown };
  if (Array.isArray(value.navTabs)) await db.setting.update({ where: { key: "portal" }, data: { value: { ...value, navTabs: value.navTabs.filter((t) => t !== "contracts") } as Prisma.InputJsonValue } });
  await db.user.updateMany({ where: { email: E2E_REQUESTER_EMAIL }, data: { customerId: null, requestViewScope: null } });
  await db.serviceContract.deleteMany({ where: { customer: { name: { startsWith: NAME } } } });
  await db.site.deleteMany({ where: { name: { startsWith: NAME } } });
  await db.customer.deleteMany({ where: { name: { startsWith: NAME } } });
}

async function on(run: string) {
  await off();
  const today = new Date(new Date().toISOString().slice(0, 10));
  const at = (days: number) => new Date(today.getTime() + days * DAY);
  const admin = await db.user.findUniqueOrThrow({ where: { email: E2E_ADMIN_EMAIL }, select: { id: true } });
  const priorities = await db.priority.findMany({ orderBy: { sortOrder: "asc" }, take: 2, select: { id: true } });
  const customer = async (name: string) => (await db.customer.create({ data: { name: `${NAME} ${run} ${name}` } })).id;
  const ours = await customer("Lakeview Hotels");
  const other = await customer("Hillside Mills");
  const lobby = await db.site.create({ data: { name: `${NAME} ${run} City hotel`, customerId: ours } });
  const resort = await db.site.create({ data: { name: `${NAME} ${run} Beach resort`, customerId: ours } });
  const contract = async (customerId: string, name: string, more: object) => {
    const [{ nextval }] = await db.$queryRaw<{ nextval: bigint }[]>`SELECT nextval('service_contract_number_seq')`;
    return db.serviceContract.create({ data: { number: Number(nextval), name: `${NAME} ${run} ${name}`, customerId, startDate: at(-200), endDate: at(164), ...more } });
  };
  const mine = await contract(ours, "CCTV and access control", {
    kind: "CMC",
    contractNo: "LVH/CMC/26",
    customerRef: "PO 4471",
    spareParts: "INCLUDED",
    labourTravel: "BOTH",
    supportHours: "24X7",
    ticketIntake: "DESK",
    includedServices: "Breakdown calls, cleaning and adjustment of all cameras, and a health check at each visit.",
    exclusions: "Physical damage, power problems and work by others.",
    description: "PRIVATE remark",
    value: "987654.32",
    billingNotes: "PRIVATE billing",
    escalationNotes: "PRIVATE escalation",
    slaExceptions: "PRIVATE exception",
    renewalNotes: "PRIVATE quote",
    visitTeam: "PRIVATE team",
    contactName: "PRIVATE person",
    ownerId: admin.id,
    targets: { create: priorities.map((p, i) => ({ priorityId: p.id, responseMinutes: 30 * (i + 1), onsiteMinutes: 240 * (i + 1), resolutionMinutes: 1440 * (i + 1) })) },
    assets: { create: [{ system: "CCTV", item: "Dome camera", quantity: 48, serials: "PRIVATE serial", siteId: lobby.id, sortOrder: 1 }, { system: "Access control", item: "Door controller", quantity: 6, siteId: resort.id, sortOrder: 2 }] },
    visits: {
      create: [
        { plannedFor: at(-110), doneOn: at(-109), note: "PRIVATE note", siteId: lobby.id },
        { plannedFor: at(-108), doneOn: at(-108), siteId: resort.id },
        { plannedFor: at(-20), siteId: resort.id },
        { plannedFor: at(12), siteId: lobby.id },
        { plannedFor: at(14), siteId: resort.id },
      ],
    },
  });
  const theirs = await contract(other, "Fire alarm", { kind: "AMC" });
  await contract(ours, "Last year", { startDate: at(-600), endDate: at(-236) });
  await db.user.update({ where: { email: E2E_REQUESTER_EMAIL }, data: { customerId: ours, requestViewScope: "customer" } });
  console.log(`P501 ${JSON.stringify({ mine: { number: mine.number, name: mine.name }, theirs: { number: theirs.number, name: theirs.name }, ended: `${NAME} ${run} Last year`, lobby: lobby.name })}`);
}

const [what, run] = process.argv.slice(2);
(what === "on" && /^[a-z0-9]{4,12}$/.test(run ?? "") ? on(run) : what === "off" ? off() : Promise.reject(new Error("Usage: p501-tasks.ts on RUN | off")))
  .catch((err) => {
    console.error(err);
    process.exitCode = 1;
  })
  .finally(() => db.$disconnect());
