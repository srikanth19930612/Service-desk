// Phase 88: the System log — scheduled jobs that changed something, their failures with the
// probable cause, mail given up after every retry; filters, and the 90-day clean-up.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { db } from "@/lib/db";
import { deliverQueuedEmails } from "@/lib/mail/deliver";
import { enqueueEmail } from "@/lib/mail/outbox";
import { JOB_LABELS, logSystem, parseSystemLogParams, purgeSystemLog, runLoggedJob, systemLogQuery, systemLogWhere, workDone } from "@/lib/system-log";
import { JOBS } from "@/worker/jobs";

const MARK = "@p88.int.test";
const P = "INTP88 ";

async function cleanup() {
  await db.systemLog.deleteMany({ where: { OR: [{ message: { contains: P } }, { probableCause: { contains: P } }, { message: { contains: MARK } }] } });
  await db.emailMessage.deleteMany({ where: { subject: { startsWith: P } } });
}

const mine = async (where: object = {}) =>
  db.systemLog.findMany({ where: { AND: [where, { OR: [{ message: { contains: P } }, { probableCause: { contains: P } }, { message: { contains: MARK } }] }] }, orderBy: { createdAt: "asc" } });

beforeAll(cleanup);
afterAll(async () => {
  await cleanup();
  await db.$disconnect();
});

describe("scheduled jobs", () => {
  it("every job has a module and a name in the log", () => {
    for (const j of JOBS) expect(JOB_LABELS[j.name], j.name).toBeDefined();
  });

  it("log a line only when they changed something", () => {
    expect(workDone({ archived: 0 })).toEqual([]);
    expect(workDone({ archived: 3, sentReminders: 2, note: "x" })).toEqual(["archived 3", "sent reminders 2"]);
    expect(workDone(4)).toEqual(["4"]);
    expect(workDone(undefined)).toEqual([]);
  });

  it("record work done, stay quiet otherwise, and record failures with their cause", async () => {
    JOB_LABELS["test.p88"] = { module: "Test", subModule: "P88", label: `${P}job` };
    try {
      await runLoggedJob("test.p88", async () => ({ archived: 0 }));
      expect(await mine()).toHaveLength(0);
      await runLoggedJob("test.p88", async () => ({ archived: 2 }));
      await expect(runLoggedJob("test.p88", async () => Promise.reject(new Error(`${P}disk full`)))).rejects.toThrow("disk full");
      const rows = await mine();
      expect(rows.map((r) => [r.message, r.type, r.module, r.subModule, r.action, r.probableCause])).toEqual([
        [`${P}job ran: archived 2.`, "INFO", "Test", "P88", "Run", null],
        [`${P}job failed.`, "ERROR", "Test", "P88", "Run", `${P}disk full`],
      ]);
    } finally {
      delete JOB_LABELS["test.p88"];
    }
  });
});

describe("mail", () => {
  it("logs a message given up after every retry", async () => {
    const queued = await enqueueEmail({ to: [`gone${MARK}`], subject: `${P}undeliverable`, text: "x" });
    // Its last try: four have failed already.
    await db.emailMessage.update({ where: { id: queued!.id }, data: { attempts: 4 } });
    const transport = {
      sendMail: async (m: { to: unknown }) => {
        if (JSON.stringify(m.to).includes(MARK)) throw new Error("550 mailbox unavailable");
        return { messageId: "<ok>" };
      },
    };
    await deliverQueuedEmails(5000, transport as never);
    expect((await db.emailMessage.findUniqueOrThrow({ where: { id: queued!.id } })).status).toBe("FAILED");
    const [row] = await mine({ module: "Mail" });
    expect(row).toMatchObject({ type: "ERROR", subModule: "Outgoing", action: "Send", probableCause: "550 mailbox unavailable" });
    expect(row.message).toContain(`gone${MARK}`);
  });
});

describe("filters and clean-up", () => {
  it("filter by text, type, module and time, and drop entries after 90 days", async () => {
    await logSystem({ message: `${P}old info`, module: "Assets", subModule: "Loans" });
    const old = await db.systemLog.findFirstOrThrow({ where: { message: `${P}old info` } });
    await db.systemLog.update({ where: { id: old.id }, data: { createdAt: new Date(Date.now() - 100 * 86_400_000) } });
    await logSystem({ message: `${P}fresh error`, module: "Assets", type: "ERROR", probableCause: "timeout" });
    const found = async (sp: Record<string, string>) =>
      (await db.systemLog.findMany({ where: { AND: [systemLogWhere(parseSystemLogParams(sp)), { message: { startsWith: P } }] }, select: { message: true } })).map((r) => r.message).sort();
    expect(await found({ module: "Assets" })).toEqual([`${P}fresh error`, `${P}old info`]);
    expect(await found({ type: "ERROR", module: "Assets" })).toEqual([`${P}fresh error`]);
    expect(await found({ q: "TIMEOUT" })).toEqual([`${P}fresh error`]);
    expect(await found({ range: "last30", module: "Assets" })).toEqual([`${P}fresh error`]);
    expect(parseSystemLogParams({ type: "WARN", range: "soon" })).toMatchObject({ type: "", range: "" });
    expect(systemLogQuery(parseSystemLogParams({ type: "ERROR", module: "Mail" }), 2)).toBe("?type=ERROR&module=Mail&page=2");

    expect(await purgeSystemLog()).toBeGreaterThanOrEqual(1);
    expect(await db.systemLog.findUnique({ where: { id: old.id } })).toBeNull();
    expect(await found({ module: "Assets" })).toEqual([`${P}fresh error`]);
  });
});
