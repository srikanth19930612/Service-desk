// Phase 503: what e2e/phase503.spec.ts needs in the database. Run through tsx, like e2e/db-tasks.ts.
//
// Usage: tsx e2e/p503-tasks.ts on RUN | off
//
// "on RUN": a customer with one requester, a requester of no customer (password in E2E_TMP_PASSWORD)
// and an incident template. Prints { customerId, own, other, templateId } after "P503 ", with the
// settings the test changes, as they were, for "off SETTINGS". "off": removes what is named "E2E
// P503" and puts those settings back.
import "dotenv/config";
import { PrismaPg } from "@prisma/adapter-pg";
import bcrypt from "bcryptjs";
import { PrismaClient } from "../src/generated/prisma/client";
import { E2E_DOMAIN } from "./fixtures";

const db = new PrismaClient({ adapter: new PrismaPg({ connectionString: process.env.DATABASE_URL! }) });
const NAME = "E2E P503";
const KEYS = ["portal", "fileRules", "signInRules"];

async function off(kept?: string) {
  const ids = (await db.request.findMany({ where: { subject: { startsWith: NAME } }, select: { id: true } })).map((r) => r.id);
  await db.auditLog.deleteMany({ where: { entityType: "Request", entityId: { in: ids } } });
  await db.emailMessage.deleteMany({ where: { entityType: "Request", entityId: { in: ids } } });
  await db.request.deleteMany({ where: { id: { in: ids } } });
  await db.requestTemplate.deleteMany({ where: { name: { startsWith: NAME } } });
  await db.user.deleteMany({ where: { email: { startsWith: "e2e-p503-", endsWith: E2E_DOMAIN } } });
  await db.customer.deleteMany({ where: { name: { startsWith: NAME } } });
  if (!kept) return;
  const was = JSON.parse(Buffer.from(kept, "base64url").toString("utf8")) as Record<string, object | null>;
  for (const key of KEYS) {
    const value = was[key];
    if (value) await db.setting.upsert({ where: { key }, update: { value }, create: { key, value } });
    else await db.setting.deleteMany({ where: { key } });
  }
}

async function on(run: string) {
  await off();
  const was = Object.fromEntries(await Promise.all(KEYS.map(async (key) => [key, (await db.setting.findUnique({ where: { key } }))?.value ?? null])));
  const customer = await db.customer.create({ data: { name: `${NAME} ${run} Company` } });
  const passwordHash = await bcrypt.hash(process.env.E2E_TMP_PASSWORD!, 10);
  const person = async (key: string, customerId: string | null) => (await db.user.create({ data: { email: `e2e-p503-${key}-${run}${E2E_DOMAIN}`, name: `Priya ${key}`, userType: "REQUESTER", customerId, passwordHash } })).email;
  const own = await person("own", customer.id);
  const other = await person("other", null);
  const template = await db.requestTemplate.create({ data: { name: `${NAME} ${run} Fault`, kind: "INCIDENT" } });
  console.log(`P503 ${JSON.stringify({ customerId: customer.id, own, other, templateId: template.id, kept: Buffer.from(JSON.stringify(was)).toString("base64url") })}`);
}

const [what, arg] = process.argv.slice(2);
(what === "on" && /^[a-z0-9]{4,12}$/.test(arg ?? "") ? on(arg) : what === "off" ? off(arg) : Promise.reject(new Error("Usage: p503-tasks.ts on RUN | off SETTINGS")))
  .catch((err) => {
    console.error(err);
    process.exitCode = 1;
  })
  .finally(() => db.$disconnect());