import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { db } from "@/lib/db";
import { deleteRead, noticesForEmail } from "@/lib/notifications";

const MARK = "@p22.int.test";

async function cleanup() {
  await db.user.deleteMany({ where: { email: { endsWith: MARK } } });
}

beforeAll(cleanup);
afterAll(async () => {
  await cleanup();
  await db.$disconnect();
});

describe("notification options", () => {
  it("skips people on do not disturb and deletes only read notices", async () => {
    const a = await db.user.create({ data: { email: `a${MARK}`, name: "P22 A" } });
    const b = await db.user.create({ data: { email: `b${MARK}`, name: "P22 B", notificationsPaused: true } });
    const n = await noticesForEmail(db, { to: [a.email, b.email], subject: "Hello", text: "Body" }, "http://localhost");
    expect(n).toBe(1);
    expect(await db.notification.count({ where: { userId: b.id } })).toBe(0);
    await db.notification.create({ data: { userId: a.id, title: "Old", readAt: new Date() } });
    expect((await deleteRead(a.id)).count).toBe(1);
    expect(await db.notification.count({ where: { userId: a.id } })).toBe(1);
  });
});
