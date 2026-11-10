import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { db } from "@/lib/db";
import { applyWizard, validateWizard } from "@/lib/imports/wizard";
import { cleanRuleValue, matchFilter } from "@/lib/mail/filter";
import { applyRecordFields } from "@/lib/record-fields";
import { loadCalendar } from "@/lib/requests/calendar";
import { addBusinessMinutes } from "@/lib/requests/business-hours";
import { processInboundEmails } from "@/lib/requests/inbound";

const MARK = "@p20.int.test";
const P = "INTP20 ";
let adminId: string;

async function cleanup() {
  const users = await db.user.findMany({ where: { email: { endsWith: MARK } }, select: { id: true } });
  const ids = users.map((u) => u.id);
  const reqs = await db.request.findMany({ where: { OR: [{ requesterId: { in: ids } }, { subject: { startsWith: P } }] }, select: { id: true } });
  await db.auditLog.deleteMany({ where: { entityId: { in: reqs.map((r) => r.id) } } });
  await db.emailMessage.deleteMany({ where: { OR: [{ entityId: { in: reqs.map((r) => r.id) } }, { fromAddress: { endsWith: MARK } }, { fromAddress: { endsWith: "p20-news.example" } }] } });
  await db.request.deleteMany({ where: { id: { in: reqs.map((r) => r.id) } } });
  await db.mailFilterRule.deleteMany({ where: { value: { in: ["p20-news.example", "intp20 unsubscribe"] } } });
  await db.importRun.deleteMany({ where: { fileName: { startsWith: "intp20" } } });
  await db.site.deleteMany({ where: { name: { startsWith: P } } });
  await db.category.deleteMany({ where: { name: { startsWith: P } } });
  await db.operationalHours.deleteMany({ where: { name: { startsWith: P } } });
  await db.recordField.deleteMany({ where: { key: { startsWith: "intp20" } } });
  await db.user.deleteMany({ where: { id: { in: ids } } });
}

beforeAll(async () => {
  await cleanup();
  adminId = (await db.user.create({ data: { email: `admin${MARK}`, name: "P20 Admin", userType: "TECHNICIAN" } })).id;
  await db.user.create({ data: { email: `req${MARK}`, name: "P20 Requester" } });
});

afterAll(async () => {
  await cleanup();
  await db.$disconnect();
});

describe("mail filter", () => {
  it("keeps matching mail from becoming new requests and says why", async () => {
    expect(cleanRuleValue("DOMAIN", "@P20-News.Example")).toBe("p20-news.example");
    expect(cleanRuleValue("SENDER", "not an address")).toBeNull();
    expect(matchFilter([{ kind: "DOMAIN", value: "example.com" }], { from: "a@mail.example.com", subject: "" })).not.toBeNull();
    expect(matchFilter([{ kind: "SUBJECT", value: "unsubscribe" }], { from: "a@b.co", subject: "Weekly offers" })).toBeNull();

    await db.mailFilterRule.create({ data: { kind: "DOMAIN", value: "p20-news.example" } });
    await db.mailFilterRule.create({ data: { kind: "SUBJECT", value: "intp20 unsubscribe" } });
    const mk = (from: string, subject: string) =>
      db.emailMessage.create({ data: { direction: "INBOUND", status: "RECEIVED", messageId: `<${Math.random().toString(36).slice(2)}@x>`, fromAddress: from, toAddresses: ["desk@example.com"], subject, textBody: "Hi", headers: {} } });
    const news = await mk("offers@p20-news.example", `${P}Big sale`);
    const optout = await mk(`req${MARK}`, `${P}INTP20 Unsubscribe me`);
    const real = await mk(`req${MARK}`, `${P}Laptop broken`);
    await processInboundEmails();
    const get = (id: string) => db.emailMessage.findUniqueOrThrow({ where: { id } });
    expect(await get(news.id)).toMatchObject({ status: "IGNORED" });
    expect((await get(news.id)).note).toMatch(/Blocked by the mail filter \(sender domain is "p20-news.example"\)/);
    expect((await get(optout.id)).status).toBe("IGNORED");
    expect((await get(real.id)).status).toBe("PROCESSED");
    expect(await db.request.count({ where: { subject: { startsWith: P } } })).toBe(1);
  });
});

describe("special operational hours", () => {
  it("are loaded into the SLA calendar", async () => {
    const hours = await db.operationalHours.create({
      data: {
        name: `${P}Hours`,
        days: { create: [1, 2, 3, 4, 5].map((weekday) => ({ weekday, startMinute: 540, endMinute: 1080 })) },
        exceptions: { create: { date: new Date("2026-10-14T00:00:00Z"), isWorkingDay: false } },
      },
    });
    const site = await db.site.create({ data: { name: `${P}Site`, timeZone: "Asia/Kolkata", operationalHoursId: hours.id } });
    const cal = await loadCalendar(site.id);
    expect(cal.exceptions).toEqual([{ date: "2026-10-14", isWorkingDay: false, startMinute: 540, endMinute: 1080 }]);
    // Wed 14 Oct is closed: an hour of work from Wed 10:00 IST ends Thu 10:00 IST.
    expect(addBusinessMinutes(new Date("2026-10-14T04:30:00Z"), 60, cal).toISOString()).toBe("2026-10-15T04:30:00.000Z");
  });
});

describe("import wizard", () => {
  it("adds and updates lists by name, builds category trees and loads past requests", async () => {
    const sites = await validateWizard("sites", `name,description,time zone\n${P}Pune,Second office,Asia/Kolkata\n${P}Bad,,Mars/Base`);
    expect(sites.rows[1].errors.join(" ")).toMatch(/not a time zone/);
    const okSites = await validateWizard("sites", `name,description\n${P}Pune,Second office`);
    expect(await applyWizard("sites", "intp20-sites.csv", okSites.rows, adminId)).toEqual({ created: 1, updated: 0 });
    const again = await validateWizard("sites", `name,description\n${P}Pune,Renamed office`);
    expect(again.rows[0].existing).toBe(true);
    await applyWizard("sites", "intp20-sites2.csv", again.rows, adminId);
    expect((await db.site.findUniqueOrThrow({ where: { name: `${P}Pune` } })).description).toBe("Renamed office");

    const cats = await validateWizard("categories", `category,sub category,item\n${P}Printers,Laser,Jam\n${P}Printers,Laser,Toner\n${P}Printers,Inkjet,`);
    await applyWizard("categories", "intp20-cats.csv", cats.rows, adminId);
    const tree = await db.category.findUniqueOrThrow({ where: { name: `${P}Printers` }, include: { subCategories: { include: { items: true }, orderBy: { name: "asc" } } } });
    expect(tree.subCategories.map((s) => [s.name, s.items.map((i) => i.name).sort()])).toEqual([
      ["Inkjet", []],
      ["Laser", ["Jam", "Toner"]],
    ]);

    const bad = await validateWizard("requests", `subject,requester email,status,created at\n${P}Old,nobody${MARK},Closed,2026-01-05 10:30`);
    expect(bad.rows[0].errors.join(" ")).toMatch(/import users first/);
    const reqs = await validateWizard("requests", `subject,requester email,status,created at,resolved at,resolution\n${P}Old printer ticket,req${MARK},Closed,2026-01-05 10:30,2026-01-05 12:00,Restarted`);
    expect(reqs.rows[0].errors).toEqual([]);
    await applyWizard("requests", "intp20-reqs.csv", reqs.rows, adminId);
    const r = await db.request.findFirstOrThrow({ where: { subject: `${P}Old printer ticket` }, include: { status: true } });
    expect(r.status.systemKey).toBe("closed");
    expect(r.createdAt.toISOString()).toBe("2026-01-05T05:00:00.000Z");
    expect(r.closedAt?.toISOString()).toBe("2026-01-05T06:30:00.000Z");
    expect(await db.emailMessage.count({ where: { entityId: r.id } })).toBe(0);
    expect(await db.importRun.count({ where: { fileName: { startsWith: "intp20" } } })).toBe(4);
  });
});

describe("user additional fields", () => {
  it("are validated and stored on the user", async () => {
    await db.recordField.create({ data: { module: "USER", key: "intp20_badge", label: `${P}Badge`, type: "TEXT", required: true } });
    const bad = await applyRecordFields(db, "USER", {}, {});
    expect(bad?.errors).toHaveProperty(["cf.intp20_badge"]);
    const ok = await applyRecordFields(db, "USER", { intp20_badge: "B-17" }, {});
    expect(ok?.values).toEqual({ intp20_badge: "B-17" });
  });
});
