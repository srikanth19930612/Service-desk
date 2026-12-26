// Phase 490: what e2e/phase490.spec.ts needs in the database. Run through tsx, like e2e/db-tasks.ts.
//
// Usage: tsx e2e/p490-tasks.ts on RUN | off
//
// "on RUN": a category "E2E P490 RUN Doors" with two sub categories, issue types and requested
// services, a make field that follows the category, and an incident template whose requester view
// asks for them. Prints { templateId, categoryId } after "P490 ".
// "off": removes everything named "E2E P490".
import "dotenv/config";
import { PrismaPg } from "@prisma/adapter-pg";
import { Prisma, PrismaClient } from "../src/generated/prisma/client";

const db = new PrismaClient({ adapter: new PrismaPg({ connectionString: process.env.DATABASE_URL! }) });
const NAME = "E2E P490";
const KEY = "e2e_p490_make";

async function off() {
  const ids = (await db.request.findMany({ where: { subject: { startsWith: NAME } }, select: { id: true } })).map((r) => r.id);
  await db.auditLog.deleteMany({ where: { entityType: "Request", entityId: { in: ids } } });
  await db.emailMessage.deleteMany({ where: { entityType: "Request", entityId: { in: ids } } });
  await db.request.deleteMany({ where: { id: { in: ids } } });
  await db.requestTemplate.deleteMany({ where: { name: { startsWith: NAME } } });
  await db.category.deleteMany({ where: { name: { startsWith: NAME } } });
  await db.customField.deleteMany({ where: { key: KEY } });
}

async function on(run: string) {
  await off();
  const items = (issues: string[], services: string[]) => ({
    create: [...issues.map((name) => ({ name, kind: "INCIDENT" as const })), ...services.map((name) => ({ name, kind: "SERVICE_REQUEST" as const }))].map((i, n) => ({ ...i, sortOrder: n + 1 })),
  });
  const doors = await db.category.create({
    data: {
      name: `${NAME} ${run} Doors`,
      sortOrder: 9000,
      subCategories: { create: [{ name: "Locks", sortOrder: 1, items: items(["Jammed", "Worn"], ["New key"]) }, { name: "Gates", sortOrder: 2, items: items([], ["Oil the gate"]) }] },
    },
  });
  await db.category.create({ data: { name: `${NAME} ${run} Lifts`, sortOrder: 9001 } });
  await db.customField.create({
    data: {
      key: KEY,
      label: `${NAME} Make`,
      type: "SELECT",
      showInPortal: true,
      portalPlacedOnly: true,
      options: [{ key: "bolt", label: "Bolt" }, { key: "acme", label: "Acme" }],
      categoryChoices: { [doors.id]: ["bolt", "acme"] },
    },
  });
  const requesterLayout = { sections: [{ title: "", left: ["categoryId", "subCategoryId", "itemId", `cf.${KEY}`, "subject", "description"], right: [] }], readOnly: [], required: ["categoryId", "subCategoryId", "itemId"] };
  const template = await db.requestTemplate.create({ data: { name: `${NAME} ${run} Faults`, kind: "INCIDENT", requesterLayout: requesterLayout as Prisma.InputJsonValue } });
  console.log(`P490 ${JSON.stringify({ templateId: template.id, categoryId: doors.id })}`);
}

const [what, run] = process.argv.slice(2);
(what === "on" && /^[a-z0-9]{4,12}$/.test(run ?? "") ? on(run) : what === "off" ? off() : Promise.reject(new Error("Usage: p490-tasks.ts on <run> | off")))
  .catch((err) => {
    console.error(err);
    process.exitCode = 1;
  })
  .finally(() => db.$disconnect());
