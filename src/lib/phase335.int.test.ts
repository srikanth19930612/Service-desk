// Phase 335: a loan's due day, picked in a date box, is the end of that day in the zone of the
// person picking it (it was 23:59 in the server's zone). The loan mails give the due day as each
// reader reads it (their own zone and format), and the asset's History names it as picked.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { sendLoanDueNotices } from "@/lib/assets/follow-ups";
import { loanDueAt } from "@/lib/assets/loan-dates";
import { createAsset, extendLoan, lendAsset } from "@/lib/assets/service";
import { db } from "@/lib/db";
import { getSetting, saveSetting } from "@/lib/settings";

const MARK = "@p335.int.test";
const P = "INTP335 ";
const EVENTS = ["asset.loan.user", "asset.loan.extended.user", "asset.loan.due"];
const NEW_YORK = "America/New_York";
type Person = { id: string; name: string; email: string };
const people: Record<string, Person> = {};
let saved: Awaited<ReturnType<typeof db.notificationTemplate.findMany>> = [];
let original: Awaited<ReturnType<typeof getSetting<"assets">>>;
let productId = "";

async function cleanup() {
  const uids = (await db.user.findMany({ where: { email: { endsWith: MARK } }, select: { id: true } })).map((u) => u.id);
  const ids = (await db.asset.findMany({ where: { name: { startsWith: P } }, select: { id: true } })).map((a) => a.id);
  await db.auditLog.deleteMany({ where: { entityId: { in: ids } } });
  await db.emailMessage.deleteMany({ where: { OR: [{ entityId: { in: ids } }, { subject: { startsWith: P } }] } });
  await db.asset.deleteMany({ where: { id: { in: ids } } });
  await db.notification.deleteMany({ where: { userId: { in: uids } } });
  await db.user.deleteMany({ where: { id: { in: uids } } });
}

const setRule = (event: string, recipients: string[]) => {
  const data = { enabled: true, subject: `${P}${event}`, body: "due {{loan.due}}", recipients, leadDays: 0, leadAfter: false, repeatDays: null };
  return db.notificationTemplate.upsert({ where: { event }, update: data, create: { event, ...data } });
};

/** What follows "due " in the one mail of `event` to `who`. */
async function dueIn(who: string, event: string) {
  const mails = await db.emailMessage.findMany({ where: { toAddresses: { has: `${who}${MARK}` }, subject: `${P}${event}` }, select: { textBody: true } });
  expect(mails).toHaveLength(1);
  return /due (.+)/.exec(mails[0].textBody ?? "")![1].trim();
}

beforeAll(async () => {
  saved = await db.notificationTemplate.findMany({ where: { event: { in: EVENTS } } });
  original = await getSetting("assets");
  await cleanup();
  const make = async (key: string, userType: "REQUESTER" | "TECHNICIAN", timeZone: string | null) => {
    const u = await db.user.create({ data: { email: `${key}${MARK}`, name: `P335 ${key}`, userType, timeZone } });
    people[key] = { id: u.id, name: u.name, email: u.email };
  };
  // The lender and the borrower in New York; a technician told of due loans, in Auckland.
  await make("lender", "TECHNICIAN", NEW_YORK);
  await make("borrower", "REQUESTER", NEW_YORK);
  await make("watcher", "TECHNICIAN", "Pacific/Auckland");
  productId = (await db.product.findFirstOrThrow()).id;
  await saveSetting("assets", { ...original, loanOnlyLoanable: false, askAcknowledgement: false });
  for (const e of EVENTS) await setRule(e, [people.watcher.id]);
});

afterAll(async () => {
  await db.notificationTemplate.deleteMany({ where: { event: { in: EVENTS } } });
  for (const r of saved) await db.notificationTemplate.create({ data: { ...r, recipients: r.recipients ?? undefined } });
  await saveSetting("assets", original);
  await cleanup();
  await db.$disconnect();
});

const lender = () => ({ id: people.lender.id, name: people.lender.name, type: "user" as const, timeZone: NEW_YORK });

describe("a loan lent in New York, due back on 14 January", () => {
  it("is due at 23:59 there, and its mails and History name the day as each reader reads it", async () => {
    const a = await createAsset({ name: `${P}projector`, productId }, lender());
    const dueAt = loanDueAt("2031-01-14", NEW_YORK)!;
    await lendAsset(a.id, people.borrower.id, dueAt, null, lender());
    expect((await db.assetLoan.findFirstOrThrow({ where: { assetId: a.id } })).dueAt.toISOString()).toBe("2031-01-15T04:59:00.000Z");

    // The borrower, in New York, reads the 14th (the UTC day would be the 15th).
    const lent = await dueIn("borrower", "asset.loan.user");
    expect(lent).toContain("14");
    expect(lent).not.toContain("15");
    const history = await db.auditLog.findFirstOrThrow({ where: { entityId: a.id, action: "asset.lent" } });
    expect(JSON.stringify(history.changes)).toContain("due 2031-01-14");

    // Due back: the borrower reads the 14th; the technician in Auckland, where it is then the 15th, reads the 15th.
    await sendLoanDueNotices(new Date(dueAt.getTime() + 60_000));
    const told = await dueIn("borrower", "asset.loan.due");
    expect(told).toContain("14");
    expect(told).not.toContain("15");
    expect(await dueIn("watcher", "asset.loan.due")).toContain("15");
  });

  it("extended to the 20th, says the 20th", async () => {
    const a = await createAsset({ name: `${P}camera`, productId }, lender());
    await lendAsset(a.id, people.borrower.id, loanDueAt("2031-01-14", NEW_YORK)!, null, lender());
    const loan = await db.assetLoan.findFirstOrThrow({ where: { assetId: a.id } });
    await db.emailMessage.deleteMany({ where: { subject: `${P}asset.loan.extended.user` } });
    await extendLoan(loan.id, loanDueAt("2031-01-20", NEW_YORK)!, lender());
    const extended = await dueIn("borrower", "asset.loan.extended.user");
    expect(extended).toContain("20");
    expect(extended).not.toContain("21");
    const history = await db.auditLog.findFirstOrThrow({ where: { entityId: a.id, action: "asset.loan_extended" } });
    expect(JSON.stringify(history.changes)).toContain("Due 2031-01-20");
  });
});
