// Phase 416: a sign-in from a browser the person has not used before is told to them.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { noteSignInDevice } from "@/lib/auth/devices";
import { db } from "@/lib/db";

const MARK = "@p416.int.test";
const CHROME = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36";
const CHROME_NEXT = CHROME.replace("140.0.0.0", "141.0.0.0");
const FIREFOX = "Mozilla/5.0 (X11; Linux x86_64; rv:141.0) Gecko/20100101 Firefox/141.0";
const SAFARI = "Mozilla/5.0 (Macintosh; Intel Mac OS X 15_6) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/19.0 Safari/605.1.15";
let technician: string;
let requester: string;

const clean = async () => {
  const users = await db.user.findMany({ where: { email: { endsWith: MARK } }, select: { id: true } });
  const ids = users.map((u) => u.id);
  await db.emailMessage.deleteMany({ where: { entityType: "User", entityId: { in: ids } } });
  await db.auditLog.deleteMany({ where: { actorId: { in: ids } } });
  await db.user.deleteMany({ where: { id: { in: ids } } });
};

beforeAll(async () => {
  await clean();
  technician = (await db.user.create({ data: { email: `tech${MARK}`, name: "P416 Technician", userType: "TECHNICIAN" } })).id;
  requester = (await db.user.create({ data: { email: `req${MARK}`, name: "P416 Requester", userType: "REQUESTER" } })).id;
});

afterAll(async () => {
  await clean();
  await db.$disconnect();
});

const notices = (userId: string) => db.notification.findMany({ where: { userId }, orderBy: { createdAt: "asc" } });
const mails = (userId: string) => db.emailMessage.findMany({ where: { entityType: "User", entityId: userId }, orderBy: { createdAt: "asc" } });

describe("the browser a sign-in comes from", () => {
  it("is kept without a word the first time an account is seen", async () => {
    expect(await noteSignInDevice(technician, CHROME, "203.0.113.7")).toBe("first");
    expect(await notices(technician)).toHaveLength(0);
    expect(await mails(technician)).toHaveLength(0);
    expect(await db.knownDevice.findMany({ where: { userId: technician } })).toMatchObject([{ label: "Chrome on Windows", firstIp: "203.0.113.7" }]);
  });

  it("is known again afterwards, also once the browser was updated", async () => {
    expect(await noteSignInDevice(technician, CHROME, "203.0.113.7")).toBe("known");
    expect(await noteSignInDevice(technician, CHROME_NEXT, "198.51.100.9")).toBe("known");
    expect(await notices(technician)).toHaveLength(0);
    expect(await db.knownDevice.count({ where: { userId: technician } })).toBe(1);
  });

  it("is told to a technician when it is a new one: a bell notice, a mail, and a line in the audit log", async () => {
    expect(await noteSignInDevice(technician, FIREFOX, "198.51.100.9")).toBe("new");
    const [notice] = await notices(technician);
    expect(notice).toMatchObject({ title: "New sign-in to your account: Firefox on Linux", link: "/account" });
    expect(notice.body).toContain("198.51.100.9");
    const [mail] = await mails(technician);
    expect(mail.subject).toBe("New sign-in to your Service Desk account");
    expect(mail.toAddresses).toEqual([`tech${MARK}`]);
    expect(mail.textBody).toContain("Firefox on Linux from the address 198.51.100.9");
    expect(await db.auditLog.count({ where: { actorId: technician, action: "login.new_device" } })).toBe(1);
    // The same browser again is no news.
    expect(await noteSignInDevice(technician, FIREFOX, "198.51.100.9")).toBe("known");
    expect(await notices(technician)).toHaveLength(1);
    expect(await mails(technician)).toHaveLength(1);
  });

  it("is told to a requester by the bell only: no mail goes to a customer", async () => {
    expect(await noteSignInDevice(requester, CHROME, null)).toBe("first");
    expect(await noteSignInDevice(requester, SAFARI, null)).toBe("new");
    expect(await notices(requester)).toMatchObject([{ title: "New sign-in to your account: Safari on Mac" }]);
    expect(await mails(requester)).toHaveLength(0);
  });

  it("never stops a sign-in: an account that is gone gives no error", async () => {
    expect(await noteSignInDevice("no-such-user", CHROME, null)).toBeNull();
  });
});