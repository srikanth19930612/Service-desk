// Phase 406: what e2e/phase406.spec.ts needs in the database. Run through tsx, like e2e/db-tasks.ts
// (the Prisma client is ESM). A file of its own, so the phases built side by side do not all edit
// the one list of tasks.
//
// Usage: tsx e2e/p406-tasks.ts on RUN | off
//
// "on RUN": a site "E2E P406 RUN" with ten categories "E2E P406 RUN cat 0" to "cat 9" and fourteen
// open requests "E2E P406 RUN req <name>": three in category 0 (raised 2 hours, 3 days and 20 days
// ago), two in category 1 and one in each of the others (all older than 30 days), and one without a
// category (raised 26 hours ago). The E2E administrator's own Helpdesk layout is set to the standard
// one as shipped (their own kept aside), so the test does not depend on a standard layout an
// administrator saved before the new widgets existed. Prints the site after "P406 ".
// "off": removes everything named "E2E P406" and puts the administrator's layout back.
import "dotenv/config";
import { PrismaPg } from "@prisma/adapter-pg";
import { Prisma, PrismaClient } from "../src/generated/prisma/client";
import { DEFAULT_LAYOUT, withLayout } from "../src/lib/dashboard-layout";
import { E2E_ADMIN_EMAIL, E2E_REQUESTER_EMAIL } from "./fixtures";

const db = new PrismaClient({ adapter: new PrismaPg({ connectionString: process.env.DATABASE_URL! }) });

const NAME = "E2E P406";
const SAVED = "e2e.p406";

async function off() {
  const reqs = (await db.request.findMany({ where: { subject: { startsWith: NAME } }, select: { id: true } })).map((r) => r.id);
  await db.auditLog.deleteMany({ where: { entityType: "Request", entityId: { in: reqs } } });
  await db.emailMessage.deleteMany({ where: { entityType: "Request", entityId: { in: reqs } } });
  await db.request.deleteMany({ where: { id: { in: reqs } } });
  await db.category.deleteMany({ where: { name: { startsWith: NAME } } });
  await db.site.deleteMany({ where: { name: { startsWith: NAME } } });
  const kept = await db.setting.findUnique({ where: { key: SAVED } });
  if (kept) {
    // The administrator is a throwaway account: gone already when the run was torn down first.
    await db.user.updateMany({ where: { email: E2E_ADMIN_EMAIL }, data: { dashboardLayout: ((kept.value as { v: unknown }).v as Prisma.InputJsonValue | null) ?? Prisma.DbNull } });
    await db.setting.deleteMany({ where: { key: SAVED } });
  }
}

async function on(run: string) {
  const admin = await db.user.findUniqueOrThrow({ where: { email: E2E_ADMIN_EMAIL }, select: { id: true, dashboardLayout: true } });
  if (!(await db.setting.findUnique({ where: { key: SAVED } }))) await db.setting.create({ data: { key: SAVED, value: { v: admin.dashboardLayout } as never } });
  // Their other dashboards' layouts stay.
  await db.user.update({ where: { id: admin.id }, data: { dashboardLayout: withLayout(admin.dashboardLayout, "helpdesk", DEFAULT_LAYOUT) } });

  const label = `${NAME} ${run}`;
  const site = await db.site.create({ data: { name: label } });
  const categories: string[] = [];
  for (let i = 0; i < 10; i++) categories.push((await db.category.create({ data: { name: `${label} cat ${i}` } })).id);
  const requester = await db.user.findUniqueOrThrow({ where: { email: E2E_REQUESTER_EMAIL }, select: { id: true } });
  const open = await db.status.findUniqueOrThrow({ where: { systemKey: "open" } });
  const now = Date.now();
  const hour = 3_600_000;
  const day = 24 * hour;
  const rows: { name: string; cat: number | null; ago: number }[] = [
    { name: "c0a", cat: 0, ago: 2 * hour },
    { name: "c0b", cat: 0, ago: 3 * day },
    { name: "c0c", cat: 0, ago: 20 * day },
    { name: "c1a", cat: 1, ago: 40 * day },
    { name: "c1b", cat: 1, ago: 45 * day },
    ...Array.from({ length: 8 }, (_, i) => ({ name: `k${i + 2}`, cat: i + 2, ago: 50 * day })),
    { name: "nocat", cat: null, ago: 26 * hour },
  ];
  for (const r of rows) {
    const [{ nextval }] = await db.$queryRaw<{ nextval: bigint }[]>`SELECT nextval('request_number_seq')`;
    await db.request.create({
      data: {
        number: Number(nextval),
        subject: `${label} req ${r.name}`,
        requesterId: requester.id,
        statusId: open.id,
        siteId: site.id,
        categoryId: r.cat === null ? null : categories[r.cat],
        technicianId: null,
        priorityId: null,
        isOverdue: false,
        createdAt: new Date(now - r.ago),
        // Quiet since: only "All" time on the list shows the old ones, which the dashboard's links pin.
        lastActivityAt: new Date(now - r.ago),
      },
    });
  }
  console.log(`P406 ${JSON.stringify({ site: site.id, name: label })}`);
}

const [what, run] = process.argv.slice(2);
(what === "off" ? off() : what === "on" && run ? on(run) : Promise.reject(new Error("Usage: p406-tasks on RUN | off")))
  .then(() => db.$disconnect())
  .catch(async (e) => {
    console.error(e);
    await db.$disconnect();
    process.exit(1);
  });
