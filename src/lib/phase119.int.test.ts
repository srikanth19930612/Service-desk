// Phase 119: a person's own time zone. The forms' schemas read date-and-time fields in the zone
// they are given, and a mail to that person shows times in their zone.
import { describe, expect, it } from "vitest";
import { announcementSchema } from "@/lib/announcement-form";
import { setDateTimeFormat } from "@/lib/date-format";
import { leaveFields } from "@/lib/leave";
import { reminderSchemas } from "@/lib/reminders";
import { formatDateTimeFor } from "@/lib/time";

describe("date-and-time fields in a person's zone", () => {
  it("mean the instant in that zone", () => {
    const soon = new Date(Date.now() + 2 * 86_400_000);
    const day = soon.toISOString().slice(0, 10);
    const tokyo = reminderSchemas("Asia/Tokyo").ReminderSchema.safeParse({ note: "x", remindAt: `${day}T10:00`, emailBefore: "" });
    const paris = reminderSchemas("Europe/Paris").ReminderSchema.safeParse({ note: "x", remindAt: `${day}T10:00`, emailBefore: "" });
    expect(tokyo.success && paris.success).toBe(true);
    if (!tokyo.success || !paris.success) return;
    // 10:00 in Tokyo is 01:00 UTC; in Paris (CET in November) 09:00 UTC.
    expect(tokyo.data.remindAt.toISOString()).toBe(`${day}T01:00:00.000Z`);
    expect(paris.data.remindAt.getTime() - tokyo.data.remindAt.getTime()).toBe(8 * 3_600_000);

    const leave = leaveFields("Asia/Tokyo").safeParse({ startsAt: `${day}T09:00`, endsAt: `${day}T18:00`, reason: "" });
    expect(leave.success && leave.data.startsAt.toISOString()).toBe(`${day}T00:00:00.000Z`);
    const ann = announcementSchema("Asia/Tokyo").safeParse({ title: "t", body: "b", startsAt: `${day}T10:00`, access: "PUBLIC" });
    expect(ann.success && ann.data.startsAt?.toISOString()).toBe(`${day}T01:00:00.000Z`);
  });

  it("show in the person's zone in what is written for them alone", () => {
    setDateTimeFormat("yyyy-MM-dd HH:mm:ss");
    try {
      expect(formatDateTimeFor({ timeZone: "Asia/Tokyo", dateTimeFormat: null }, new Date("2026-11-01T01:00:00Z"))).toBe("2026-11-01 10:00:00");
    } finally {
      setDateTimeFormat("default");
    }
  });
});
