// Phase 502: what e2e/phase502.spec.ts needs in the database. Run through tsx, like e2e/db-tasks.ts.
//
// Usage: tsx e2e/p502-tasks.ts on RUN | off
//
// "on RUN": a technician (password in E2E_TMP_PASSWORD) whose only role is Site Administrator, with
// the Setup rights at its sites that desks installed before Phase 502 still store for the role; and
// an incident template for the portal. Prints { email, templateId } after "P502 ". "off": removes
// what is named "E2E P502"; the role's stored rights are left as they were found.
import "dotenv/config";
import { PrismaPg } from "@prisma/adapter-pg";
import bcrypt from "bcryptjs";
import { PrismaClient } from "../src/generated/prisma/client";
import { ALL_PERMISSIONS, isSetupRight } from "../src/lib/permissions";
import { E2E_DOMAIN } from "./fixtures";

const db = new PrismaClient({ adapter: new PrismaPg({ connectionString: process.env.DATABASE_URL! }) });
const NAME = "E2E P502";

async function off() {
  const ids = (await db.request.findMany({ where: { subject: { startsWith: NAME } }, select: { id: true } })).map((r) => r.id);
  await db.auditLog.deleteMany({ where: { entityType: "Request", entityId: { in: ids } } });
  await db.emailMessage.deleteMany({ where: { entityType: "Request", entityId: { in: ids } } });
  await db.request.deleteMany({ where: { id: { in: ids } } });
  await db.requestTemplate.deleteMany({ where: { name: { startsWith: NAME } } });
  await db.user.deleteMany({ where: { email: { startsWith: "e2e-p502-", endsWith: E2E_DOMAIN } } });
  await db.role.deleteMany({ where: { name: { startsWith: NAME } } });
}

async function on(run: string) {
  await off();
  // A role as the desk stored it before: every right but the vault's, at the person's sites.
  const role = await db.role.create({
    data: { name: `${NAME} ${run} Site Administrator`, permissions: { create: ALL_PERMISSIONS.filter((p) => p.module !== "passwords").map((p) => ({ ...p, scope: "SITE" as const })) } },
    select: { id: true, permissions: { select: { module: true } } },
  });
  if (!role.permissions.some((p) => isSetupRight(p.module))) throw new Error("The role must hold the old Setup rights.");
  const site = await db.site.findFirstOrThrow({ select: { id: true } });
  const email = `e2e-p502-${run}${E2E_DOMAIN}`;
  await db.user.create({ data: { email, name: `${NAME} ${run} Site admin`, userType: "TECHNICIAN", siteId: site.id, passwordHash: await bcrypt.hash(process.env.E2E_TMP_PASSWORD!, 10), roles: { create: { roleId: role.id } } } });
  const template = await db.requestTemplate.create({ data: { name: `${NAME} ${run} Fault`, kind: "INCIDENT" } });
  console.log(`P502 ${JSON.stringify({ email, templateId: template.id })}`);
}

const [what, run] = process.argv.slice(2);
(what === "on" && /^[a-z0-9]{4,12}$/.test(run ?? "") ? on(run) : what === "off" ? off() : Promise.reject(new Error("Usage: p502-tasks.ts on RUN | off")))
  .catch((err) => {
    console.error(err);
    process.exitCode = 1;
  })
  .finally(() => db.$disconnect());
