// Phase 439: what e2e/phase439.spec.ts needs in the database. Run through tsx, like e2e/db-tasks.ts.
//
// Usage: tsx e2e/p439-tasks.ts on RUN | off
//
// "on RUN": three closed requests of the E2E requester, "E2E P439 RUN near", "... mid" and "... far",
// closed 1, 30 and 100 hours ago, with the E2E technician as their technician; replies reopen within
// 24 hours (the saved settings are kept aside). Prints their numbers after "P439 ".
// "off": removes everything named "E2E P439", and puts the settings and the notification rules back.
import "dotenv/config";
import { PrismaPg } from "@prisma/adapter-pg";
import { Prisma, PrismaClient } from "../src/generated/prisma/client";
import { E2E_REQUESTER_EMAIL, E2E_TECH_EMAIL } from "./fixtures";

const db = new PrismaClient({ adapter: new PrismaPg({ connectionString: process.env.DATABASE_URL! }) });

const NAME = "E2E P439";
const KEPT = "e2e.p439";
const RULE = "request.followup.requester";

async function off() {
  const ids = (await db.request.findMany({ where: { subject: { startsWith: NAME } }, select: { id: true } })).map((r) => r.id);
  await db.auditLog.deleteMany({ where: { entityType: "Request", entityId: { in: ids } } });
  await db.emailMessage.deleteMany({ where: { entityType: "Request", entityId: { in: ids } } });
  await db.request.deleteMany({ where: { id: { in: ids } } });
  const kept = await db.setting.findUnique({ where: { key: KEPT } });
  if (!kept) return;
  const { requests, rule } = kept.value as { requests: Prisma.InputJsonValue | null; rule: { subject: string; body: string; enabled: boolean } | null };
  if (requests) await db.setting.update({ where: { key: "requests" }, data: { value: requests } });
  else await db.setting.deleteMany({ where: { key: "requests" } });
  await db.notificationTemplate.deleteMany({ where: { event: RULE } });
  if (rule) await db.notificationTemplate.create({ data: { event: RULE, ...rule } });
  await db.setting.delete({ where: { key: KEPT } });
}

async function on(run: string) {
  await off();
  const row = await db.setting.findUnique({ where: { key: "requests" } });
  const rule = await db.notificationTemplate.findUnique({ where: { event: RULE }, select: { subject: true, body: true, enabled: true } });
  await db.setting.create({ data: { key: KEPT, value: { requests: row?.value ?? null, rule } as Prisma.InputJsonValue } });
  await db.notificationTemplate.deleteMany({ where: { event: RULE } });
  const value = { ...((row?.value as object | null) ?? {}), reopenMode: "WITHIN_DAYS", reopenWithinHours: 24 };
  await db.setting.upsert({ where: { key: "requests" }, update: { value }, create: { key: "requests", value } });

  const requester = await db.user.findUniqueOrThrow({ where: { email: E2E_REQUESTER_EMAIL }, select: { id: true } });
  const technician = await db.user.findUniqueOrThrow({ where: { email: E2E_TECH_EMAIL }, select: { id: true } });
  const closed = await db.status.findUniqueOrThrow({ where: { systemKey: "closed" } });
  const numbers: Record<string, number> = {};
  for (const [name, hours] of [["near", 1], ["mid", 30], ["far", 100]] as const) {
    const at = new Date(Date.now() - hours * 3_600_000);
    const [{ nextval }] = await db.$queryRaw<{ nextval: bigint }[]>`SELECT nextval('request_number_seq')`;
    const r = await db.request.create({
      data: {
        number: Number(nextval),
        subject: `${NAME} ${run} ${name}`,
        description: "The camera shows no picture.",
        requesterId: requester.id,
        technicianId: technician.id,
        statusId: closed.id,
        resolution: "Replaced the cable.",
        resolvedAt: at,
        closedAt: at,
        createdAt: new Date(at.getTime() - 86_400_000),
      },
    });
    numbers[name] = r.number;
  }
  console.log(`P439 ${JSON.stringify(numbers)}`);
}

const [what, run] = process.argv.slice(2);
(what === "off" ? off() : what === "on" && run ? on(run) : Promise.reject(new Error("Usage: p439-tasks on RUN | off")))
  .then(() => db.$disconnect())
  .catch(async (e) => {
    console.error(e);
    await db.$disconnect();
    process.exit(1);
  });
