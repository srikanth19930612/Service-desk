// The announcement form's fields, shared by Setup > Announcements and the Announcements tab of
// requests, problems, changes and releases.
import type { Prisma } from "@/generated/prisma/client";
import { DateTime } from "luxon";
import * as z from "zod";
import { db } from "@/lib/db";
import { zCheckbox } from "@/lib/form";
import { choiceLabel, listedOrChosen } from "@/lib/kept-choices";
import { appTimeZone } from "@/lib/time";

/** A datetime-local value read in `zone` (the person's own, else the service desk's). */
const localDate = (optional: boolean, zone: string) =>
  z
    .string()
    .optional()
    .transform((v, ctx) => {
      if (!v) {
        if (optional) return null;
        ctx.addIssue({ code: "custom", message: "Required." });
        return z.NEVER;
      }
      const d = DateTime.fromISO(v, { zone });
      if (!d.isValid) {
        ctx.addIssue({ code: "custom", message: "Pick a date and time." });
        return z.NEVER;
      }
      return d.toJSDate();
    });

/** The announcement form's schema, reading its times in `zone`. */
export const announcementSchema = (zone: string = appTimeZone()) => z
  .object({
    title: z.string().trim().min(1, { error: "Required." }).max(200),
    body: z.string().trim().min(1, { error: "Required." }).max(10_000),
    access: z.enum(["PRIVATE", "PUBLIC", "SHARED"], { error: "Pick an access level." }).default("PRIVATE"),
    isBanner: zCheckbox,
    startsAt: localDate(false, zone),
    endsAt: localDate(true, zone),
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

export type AnnouncementShares = { shareAllTechnicians: boolean; technicianGroupIds: string[]; userGroupIds: string[] };

/**
 * "Share with" (Shared announcements only): all technicians, technician groups, user groups,
 * keeping only groups that exist. Shared needs at least one; other levels share with nobody.
 */
export async function readShares(access: "PRIVATE" | "PUBLIC" | "SHARED", formData: FormData): Promise<{ shares: AnnouncementShares; error?: string }> {
  const none: AnnouncementShares = { shareAllTechnicians: false, technicianGroupIds: [], userGroupIds: [] };
  if (access !== "SHARED") return { shares: none };
  const ids = (name: string) => [...new Set(formData.getAll(name).filter((v): v is string => typeof v === "string" && v.length > 0))].slice(0, 200);
  const [tech, users] = await Promise.all([
    db.technicianGroup.findMany({ where: { id: { in: ids("shareTechnicianGroup") } }, select: { id: true } }),
    db.userGroup.findMany({ where: { id: { in: ids("shareUserGroup") } }, select: { id: true } }),
  ]);
  const shares = { shareAllTechnicians: formData.get("shareAllTechnicians") === "on", technicianGroupIds: tech.map((g) => g.id), userGroupIds: users.map((g) => g.id) };
  if (!shares.shareAllTechnicians && shares.technicianGroupIds.length === 0 && shares.userGroupIds.length === 0) return { shares, error: "Pick who to share it with." };
  return { shares };
}

/** Replaces the announcement's share rows (none unless it is Shared). */
export async function saveShares(tx: Prisma.TransactionClient, announcementId: string, shares: AnnouncementShares) {
  await tx.announcementShare.deleteMany({ where: { announcementId } });
  const rows = [...shares.technicianGroupIds.map((technicianGroupId) => ({ announcementId, technicianGroupId })), ...shares.userGroupIds.map((userGroupId) => ({ announcementId, userGroupId }))];
  if (rows.length) await tx.announcementShare.createMany({ data: rows });
  await tx.announcement.update({ where: { id: announcementId }, data: { shareAllTechnicians: shares.shareAllTechnicians } });
}

/**
 * The groups the "Share with" field offers. Phase 288: the technician groups an announcement is
 * already shared with stay offered when switched off since (marked), so editing it keeps the share;
 * without them, an announcement shared only with such a group could no longer be saved.
 */
export async function shareOptions(sharedTechnicianGroupIds: readonly string[] = []) {
  const [technicianGroups, userGroups] = await Promise.all([
    db.technicianGroup.findMany({ where: listedOrChosen({ isActive: true }, sharedTechnicianGroupIds), orderBy: { name: "asc" }, select: { id: true, name: true, isActive: true } }),
    db.userGroup.findMany({ orderBy: { name: "asc" }, select: { id: true, name: true } }),
  ]);
  return { technicianGroups: technicianGroups.map((g) => ({ id: g.id, name: choiceLabel(g.name, g.isActive) })), userGroups };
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

/** The schema in the service desk's zone. */
export const AnnouncementSchema = announcementSchema();
