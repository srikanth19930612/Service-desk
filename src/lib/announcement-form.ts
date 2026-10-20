// The announcement form's fields, shared by Setup > Announcements and the Announcements tab of
// problems, changes and releases.
import { DateTime } from "luxon";
import * as z from "zod";
import { db } from "@/lib/db";
import { zCheckbox } from "@/lib/form";
import { appTimeZone } from "@/lib/time";

/** A datetime-local value read in the service desk's zone. */
const localDate = (optional: boolean) =>
  z
    .string()
    .optional()
    .transform((v, ctx) => {
      if (!v) {
        if (optional) return null;
        ctx.addIssue({ code: "custom", message: "Required." });
        return z.NEVER;
      }
      const d = DateTime.fromISO(v, { zone: appTimeZone() });
      if (!d.isValid) {
        ctx.addIssue({ code: "custom", message: "Pick a date and time." });
        return z.NEVER;
      }
      return d.toJSDate();
    });

export const AnnouncementSchema = z
  .object({
    title: z.string().trim().min(1, { error: "Required." }).max(200),
    body: z.string().trim().min(1, { error: "Required." }).max(10_000),
    showToRequesters: zCheckbox,
    isBanner: zCheckbox,
    startsAt: localDate(false),
    endsAt: localDate(true),
  })
  .refine((v) => !v.endsAt || !v.startsAt || v.endsAt > v.startsAt, { path: ["endsAt"], error: "Must be after the start." });

/** The form's type and priority, kept only when they are active. */
export async function announcementLookups(formData: FormData) {
  const askedType = String(formData.get("typeId") ?? "");
  const typeId = askedType ? ((await db.announcementType.findFirst({ where: { id: askedType, isActive: true }, select: { id: true } }))?.id ?? null) : null;
  const askedPriority = String(formData.get("priorityId") ?? "");
  const priorityId = askedPriority ? ((await db.priority.findFirst({ where: { id: askedPriority, isActive: true }, select: { id: true } }))?.id ?? null) : null;
  return { typeId, priorityId };
}

/** "Email to": comma- or space-separated addresses, each checked; at most 50. */
export function readEmailTo(raw: unknown): { emails: string[]; error?: string } {
  const parts = String(raw ?? "")
    .split(/[\s,;]+/)
    .map((s) => s.trim())
    .filter(Boolean);
  const bad = parts.find((p) => !z.email().safeParse(p).success);
  if (bad) return { emails: [], error: `"${bad.slice(0, 80)}" is not an email address.` };
  if (parts.length > 50) return { emails: [], error: "At most 50 addresses." };
  return { emails: [...new Set(parts.map((p) => p.toLowerCase()))] };
}
