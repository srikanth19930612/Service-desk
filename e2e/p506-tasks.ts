// Phase 506: what e2e/phase506.spec.ts needs in the database. Run through tsx, like e2e/db-tasks.ts.
//
// Usage: tsx e2e/p506-tasks.ts on RUN | move SCHEDULE_ID SITE_ID | active SCHEDULE_ID | off
//
// "on RUN": two customers with a site each, a schedule at each, a technician with every right at
// the first site only (as desks installed before Phase 502 store the Site Administrator), and a
// requester of each customer; passwords in E2E_TMP_PASSWORD. Prints JSON after "P506 ", with the HTML
// of an approval mail. "move": the schedule belongs to that site from now on. "active": prints whether
// it runs. "off": removes what is named "E2E P506".
import "dotenv/config";
import { PrismaPg } from "@prisma/adapter-pg";
import bcrypt from "bcryptjs";
import { PrismaClient } from "../src/generated/prisma/client";
import { renderEmailHtml } from "../src/lib/mail/outbox";
import { ALL_PERMISSIONS } from "../src/lib/permissions";
import { approvalButtonsHtml } from "../src/lib/requests/approval-links";
import { E2E_DOMAIN } from "./fixtures";

const db = new PrismaClient({ adapter: new PrismaPg({ connectionString: process.env.DATABASE_URL! }) });
const NAME = "E2E P506";

async function off() {
  const schedules = (await db.maintenanceSchedule.findMany({ where: { name: { startsWith: NAME } }, select: { id: true } })).map((s) => s.id);
  const people = (await db.user.findMany({ where: { email: { startsWith: "e2e-p506-", endsWith: E2E_DOMAIN } }, select: { id: true } })).map((u) => u.id);
  await db.auditLog.deleteMany({ where: { OR: [{ entityId: { in: [...schedules, ...people] } }, { actorId: { in: people } }] } });
  await db.maintenanceSchedule.deleteMany({ where: { id: { in: schedules } } });
  await db.user.deleteMany({ where: { id: { in: people } } });
  await db.role.deleteMany({ where: { name: { startsWith: NAME } } });
  await db.site.deleteMany({ where: { name: { startsWith: NAME } } });
  await db.customer.deleteMany({ where: { name: { startsWith: NAME } } });
}

async function on(run: string) {
  await off();
  const passwordHash = await bcrypt.hash(process.env.E2E_TMP_PASSWORD!, 10);
  const role = await db.role.create({
    data: { name: `${NAME} ${run} Site Administrator`, permissions: { create: ALL_PERMISSIONS.filter((p) => p.module !== "passwords").map((p) => ({ ...p, scope: "SITE" as const })) } },
  });
  const made = {} as Record<"a" | "b", { site: string; requester: string; schedule: string; name: string }>;
  const last = (await db.maintenanceSchedule.aggregate({ where: { kind: "REQUEST" }, _max: { number: true } }))._max.number ?? 0;
  for (const [i, k] of (["a", "b"] as const).entries()) {
    const customer = await db.customer.create({ data: { name: `${NAME} ${run} Customer ${k}` } });
    const site = await db.site.create({ data: { name: `${NAME} ${run} Site ${k}`, customerId: customer.id } });
    const requester = `e2e-p506-${k}-${run}${E2E_DOMAIN}`;
    const person = await db.user.create({ data: { email: requester, name: `${NAME} ${run} Person ${k}`, siteId: site.id, customerId: customer.id, passwordHash } });
    const name = `${NAME} ${run} Pump check ${k}`;
    const startsAt = new Date(Date.now() + 86_400_000);
    // Numbered far above the desk's own, so that the sequence never meets it.
    const schedule = await db.maintenanceSchedule.create({ data: { number: last + 900_000 + i, name, subject: name, requesterId: person.id, startsAt, nextRunAt: startsAt, recurrence: "DAILY", requestFields: { siteId: site.id } } });
    made[k] = { site: site.id, requester, schedule: schedule.id, name };
  }
  const admin = `e2e-p506-admin-${run}${E2E_DOMAIN}`;
  await db.user.create({ data: { email: admin, name: `${NAME} ${run} Site admin`, userType: "TECHNICIAN", siteId: made.a.site, passwordHash, roles: { create: { roleId: role.id } } } });
  const mail = renderEmailHtml("Approval needed", ["Please decide.", { html: approvalButtonsHtml(1) }, { html: '<p><a href="https://desk.example/x">An ordinary link</a></p>' }]);
  console.log(`P506 ${JSON.stringify({ admin, ...made, mail })}`);
}

const [what, a, b] = process.argv.slice(2);
const id = (v: string | undefined) => /^[a-z0-9]{10,40}$/.test(v ?? "");
(what === "on" && /^[a-z0-9]{4,12}$/.test(a ?? "")
  ? on(a)
  : what === "move" && id(a) && id(b)
    ? db.maintenanceSchedule.update({ where: { id: a }, data: { requestFields: { siteId: b } } })
    : what === "active" && id(a)
      ? db.maintenanceSchedule.findUnique({ where: { id: a }, select: { isActive: true } }).then((s) => console.log(`P506 ${JSON.stringify(s?.isActive ?? null)}`))
      : what === "off"
        ? off()
        : Promise.reject(new Error("Usage: p506-tasks.ts on RUN | move SCHEDULE_ID SITE_ID | active SCHEDULE_ID | off"))
)
  .catch((err: unknown) => {
    console.error(err);
    process.exitCode = 1;
  })
  .finally(() => db.$disconnect());