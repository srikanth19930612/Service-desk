// Phase 405: what e2e/phase405.spec.ts needs in the database. Run through tsx, like e2e/db-tasks.ts
// (the Prisma client is ESM). A file of its own, so the phases built side by side do not all edit
// the one list of tasks.
//
// Usage: tsx e2e/p405-tasks.ts on RUN | off
//
// "on RUN": everything is named "E2E P405 RUN ...", and RUN is a word no other record carries.
//   - requests of the E2E requester, assigned to the E2E administrator and in no group (so a
//     technician limited to their groups may not see them): "live printer" (raised now),
//     "old scanner" (raised on 10 March 2019), "closed copier" (closed, raised on 12 March 2019)
//     and "archived plotter" (archived, raised on 11 March 2019)
//   - a consumable "toner" and seven more, "spare 1" to "spare 7"; a software title "suite" with a
//     licence "seats" (its key is "E2E-P405-KEY-<RUN>"), a maintenance schedule "weekly backup", a
//     contract "lease", a purchase order "laptops" and an approved solution "clear a jam"
// Prints, after "P405 ", the numbers and ids the test opens, and the name of the Closed status.
// "off": removes everything named "E2E P405" and the views of it in people's Recent menus.
import "dotenv/config";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "../src/generated/prisma/client";
import { E2E_ADMIN_EMAIL, E2E_REQUESTER_EMAIL } from "./fixtures";

const db = new PrismaClient({ adapter: new PrismaPg({ connectionString: process.env.DATABASE_URL! }) });

const NAME = "E2E P405";

async function off() {
  const starts = { startsWith: NAME };
  const reqs = (await db.request.findMany({ where: { subject: starts }, select: { id: true } })).map((r) => r.id);
  const contracts = (await db.contract.findMany({ where: { name: starts }, select: { id: true } })).map((r) => r.id);
  const orders = (await db.purchaseOrder.findMany({ where: { title: starts }, select: { id: true } })).map((r) => r.id);
  const solutions = (await db.solution.findMany({ where: { title: starts }, select: { id: true } })).map((r) => r.id);
  const records = [...reqs, ...contracts, ...orders, ...solutions];
  await db.recentItem.deleteMany({ where: { entityId: { in: records } } });
  await db.auditLog.deleteMany({ where: { entityId: { in: records } } });
  await db.emailMessage.deleteMany({ where: { entityId: { in: records } } });
  await db.request.deleteMany({ where: { id: { in: reqs } } });
  await db.maintenanceSchedule.deleteMany({ where: { name: starts } });
  await db.softwareLicense.deleteMany({ where: { name: starts } });
  await db.software.deleteMany({ where: { name: starts } });
  await db.consumable.deleteMany({ where: { name: starts } });
  await db.contract.deleteMany({ where: { id: { in: contracts } } });
  await db.purchaseOrder.deleteMany({ where: { id: { in: orders } } });
  await db.solution.deleteMany({ where: { id: { in: solutions } } });
}

const next = (rows: { nextval: bigint }[]) => Number(rows[0].nextval);

async function on(run: string) {
  const label = `${NAME} ${run}`;
  const [requester, admin, open, closed] = await Promise.all([
    db.user.findUniqueOrThrow({ where: { email: E2E_REQUESTER_EMAIL }, select: { id: true } }),
    db.user.findUniqueOrThrow({ where: { email: E2E_ADMIN_EMAIL }, select: { id: true } }),
    db.status.findUniqueOrThrow({ where: { systemKey: "open" } }),
    db.status.findUniqueOrThrow({ where: { systemKey: "closed" } }),
  ]);
  // Noon UTC: the same calendar day in every time zone a desk is likely to keep.
  const day = (iso: string) => new Date(`${iso}T12:00:00Z`);
  const now = new Date();
  const numbers: Record<string, number> = {};
  for (const r of [
    { key: "live", name: "live printer", at: now, statusId: open.id, archivedAt: null },
    { key: "old", name: "old scanner", at: day("2019-03-10"), statusId: open.id, archivedAt: null },
    { key: "closed", name: "closed copier", at: day("2019-03-12"), statusId: closed.id, archivedAt: null },
    { key: "archived", name: "archived plotter", at: day("2019-03-11"), statusId: closed.id, archivedAt: now },
  ]) {
    const number = next(await db.$queryRaw<{ nextval: bigint }[]>`SELECT nextval('request_number_seq')`);
    await db.request.create({
      data: { number, subject: `${label} ${r.name}`, requesterId: requester.id, statusId: r.statusId, technicianId: admin.id, priorityId: null, isOverdue: false, createdAt: r.at, lastActivityAt: r.at, archivedAt: r.archivedAt },
    });
    numbers[r.key] = number;
  }

  const consumable = await db.consumable.create({ data: { name: `${label} toner`, category: "Printing", quantity: 4, createdById: admin.id } });
  // Seven more, so the search across every module (six to a module) has more consumables than it shows.
  for (let i = 1; i <= 7; i++) await db.consumable.create({ data: { name: `${label} spare ${i}`, category: "Printing", quantity: i, createdById: admin.id } });
  const software = await db.software.create({ data: { name: `${label} suite` } });
  const licence = await db.softwareLicense.create({ data: { softwareId: software.id, name: `${label} seats`, licenseKey: `E2E-P405-KEY-${run}` } });
  const last = await db.maintenanceSchedule.aggregate({ where: { kind: "REQUEST" }, _max: { number: true } });
  const schedule = await db.maintenanceSchedule.create({
    data: { number: (last._max.number ?? 0) + 1, name: `${label} weekly backup`, subject: "Check the backup", requesterId: requester.id, startsAt: new Date(now.getTime() + 30 * 86_400_000), createdById: admin.id },
  });
  const contract = await db.contract.create({
    data: { number: next(await db.$queryRaw<{ nextval: bigint }[]>`SELECT nextval('contract_number_seq')`), name: `${label} lease`, startDate: day("2019-01-01"), ownerId: admin.id, createdById: admin.id },
  });
  const order = await db.purchaseOrder.create({
    data: { number: next(await db.$queryRaw<{ nextval: bigint }[]>`SELECT nextval('po_number_seq')`), title: `${label} laptops`, requestedById: admin.id, ownerId: admin.id },
  });
  const solution = await db.solution.create({
    data: {
      number: next(await db.$queryRaw<{ nextval: bigint }[]>`SELECT nextval('solution_number_seq')`),
      title: `${label} clear a jam`,
      content: "Open the rear tray and pull the sheet out.",
      status: "APPROVED",
      authorId: admin.id,
    },
  });
  console.log(
    `P405 ${JSON.stringify({ name: label, closed: closed.name, requests: numbers, consumable: consumable.id, licence: licence.id, schedule: schedule.id, contract: contract.id, order: order.id, solution: solution.number })}`,
  );
}

const [what, run] = process.argv.slice(2);
(what === "off" ? off() : what === "on" && run ? on(run) : Promise.reject(new Error("Usage: p405-tasks on RUN | off")))
  .then(() => db.$disconnect())
  .catch(async (e) => {
    console.error(e);
    await db.$disconnect();
    process.exit(1);
  });
