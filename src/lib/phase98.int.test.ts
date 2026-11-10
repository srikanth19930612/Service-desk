// Phase 98: the organisation's date and time format. Saving it applies at once in this
// process; other processes (the worker, another web server) pick it up when they refresh.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { db } from "@/lib/db";
import { currentDateTimeFormat, setDateTimeFormat } from "@/lib/date-format";
import { instanceSettings, refreshDateTimeFormat, saveInstance } from "@/lib/instance";
import { getSetting, saveSetting } from "@/lib/settings";
import { formatDateTime } from "@/lib/time";

const MARK = "@p98.int.test";
const D = new Date("2026-10-25T06:08:01Z");
let adminId = "";
let before: Awaited<ReturnType<typeof getSetting<"instance">>>;

beforeAll(async () => {
  before = await getSetting("instance");
  adminId = (await db.user.create({ data: { email: `admin${MARK}`, name: "P98 Admin", userType: "TECHNICIAN" } })).id;
});

afterAll(async () => {
  await saveSetting("instance", before);
  setDateTimeFormat(before.dateTimeFormat);
  await db.auditLog.deleteMany({ where: { actorId: adminId } });
  await db.user.deleteMany({ where: { email: { endsWith: MARK } } });
  await db.$disconnect();
});

describe("the date and time format", () => {
  it("applies once saved, and is picked up by a refresh where it was saved elsewhere", async () => {
    const { name, description, startOfWeek } = await instanceSettings();
    const fields = { name, description, startOfWeek };
    await saveInstance({ ...fields, dateTimeFormat: "yyyy-MM-dd HH:mm:ss" }, null, false, adminId);
    expect(currentDateTimeFormat()).toBe("yyyy-MM-dd HH:mm:ss");
    expect(formatDateTime(D, "Asia/Kolkata")).toBe("2026-10-25 11:38:01");

    // As if another process had saved it: this one follows on its next refresh.
    await saveSetting("instance", { ...(await getSetting("instance")), dateTimeFormat: "dd/MM/yyyy HH:mm" });
    expect(formatDateTime(D, "Asia/Kolkata")).toBe("2026-10-25 11:38:01");
    await refreshDateTimeFormat();
    expect(formatDateTime(D, "Asia/Kolkata")).toBe("25/10/2026 11:38");

    await expect(saveInstance({ ...fields, dateTimeFormat: "YYYY" as never }, null, false, adminId)).rejects.toThrow();
  });
});
