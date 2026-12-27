// Phase 500: what e2e/phase500.spec.ts needs in the database. Run through tsx, like e2e/db-tasks.ts.
//
// Usage: tsx e2e/p500-tasks.ts on RUN | state | off
//
// "on RUN": two customers, each with a requester and a request that holds a mobile number (a field
// with personal details, shown in the portal); the E2E requester is put at the first customer. A
// template and a home page to share with that customer. Prints what it made after "P500 ".
// "state": the E2E requester's stored scope. "off": removes everything named "E2E P500".
import "dotenv/config";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "../src/generated/prisma/client";
import { E2E_DOMAIN, E2E_REQUESTER_EMAIL } from "./fixtures";

const db = new PrismaClient({ adapter: new PrismaPg({ connectionString: process.env.DATABASE_URL! }) });
const NAME = "E2E P500";
const KEY = "e2e_p500_mobile";

async function off() {
  await db.user.updateMany({ where: { email: E2E_REQUESTER_EMAIL }, data: { customerId: null, requestViewScope: null } });
  const ids = (await db.request.findMany({ where: { subject: { startsWith: NAME } }, select: { id: true } })).map((r) => r.id);
  await db.auditLog.deleteMany({ where: { entityType: "Request", entityId: { in: ids } } });
  await db.request.deleteMany({ where: { id: { in: ids } } });
  await db.portalPage.deleteMany({ where: { name: { startsWith: NAME } } });
  await db.requestTemplate.deleteMany({ where: { name: { startsWith: NAME } } });
  await db.customField.deleteMany({ where: { key: KEY } });
  await db.user.deleteMany({ where: { email: { startsWith: "e2e-p500-" }, name: { startsWith: NAME } } });
  await db.customer.deleteMany({ where: { name: { startsWith: NAME } } });
}

async function on(run: string) {
  await off();
  const status = await db.status.findFirstOrThrow({ where: { systemKey: "open" } });
  await db.customField.create({ data: { key: KEY, label: `${NAME} Mobile`, type: "TEXT", showInPortal: true, holdsPii: true } });
  const side = async (company: string, person: string, subject: string, mobile: string) => {
    const customer = await db.customer.create({ data: { name: `${NAME} ${run} ${company}` } });
    const who = await db.user.create({ data: { email: `e2e-p500-${person.toLowerCase()}-${run}${E2E_DOMAIN}`, name: `${NAME} ${run} ${person}`, userType: "REQUESTER", customerId: customer.id } });
    const [{ nextval }] = await db.$queryRaw<{ nextval: bigint }[]>`SELECT nextval('request_number_seq')`;
    const r = await db.request.create({
      data: { number: Number(nextval), kind: "INCIDENT", subject: `${NAME} ${run} ${subject}`, requesterId: who.id, createdById: who.id, statusId: status.id, customerId: customer.id, customFields: { [KEY]: mobile } },
    });
    return { customerId: customer.id, customer: customer.name, person: who.name, number: r.number, subject: r.subject, mobile };
  };
  const ours = await side("Lakeview Hotels", "Meera", "Lobby camera is offline", "90000 00001");
  const other = await side("Hillside Mills", "Arjun", "Gate barrier does not open", "90000 00002");
  await db.user.update({ where: { email: E2E_REQUESTER_EMAIL }, data: { customerId: ours.customerId, requestViewScope: null } });
  const template = await db.requestTemplate.create({ data: { name: `${NAME} ${run} Guest wifi`, kind: "SERVICE_REQUEST", description: "New guest wireless access" } });
  const page = await db.portalPage.create({ data: { name: `${NAME} ${run} Home`, widgets: ["announcements"], columns: 1 } });
  console.log(`P500 ${JSON.stringify({ ours, other, templateId: template.id, template: template.name, pageId: page.id, page: page.name })}`);
}

async function state() {
  const u = await db.user.findUniqueOrThrow({ where: { email: E2E_REQUESTER_EMAIL }, select: { requestViewScope: true } });
  console.log(`P500 ${JSON.stringify({ scope: u.requestViewScope })}`);
}

const [what, run] = process.argv.slice(2);
(what === "on" && /^[a-z0-9]{4,12}$/.test(run ?? "") ? on(run) : what === "state" ? state() : what === "off" ? off() : Promise.reject(new Error("Usage: p500-tasks.ts on RUN | state | off")))
  .catch((err) => {
    console.error(err);
    process.exitCode = 1;
  })
  .finally(() => db.$disconnect());
