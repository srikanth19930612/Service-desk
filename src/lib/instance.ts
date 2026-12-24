// Instance settings (Setup > Instance settings), as in the reference: the desk's name and
// description, its logo, the day weeks start on, and the time zone (from the server
// configuration). The name shows in the top bar, on the sign-in page, in page titles and at the
// foot of the mails sent.
import * as z from "zod";
import { audit } from "@/lib/audit";
import { getSetting, saveSetting, type SettingValue } from "@/lib/settings";
import { bytesRefusal } from "@/lib/scan/service";
import { removeFiles, saveBuffer } from "@/lib/storage";
import { DATE_TIME_FORMATS, setDateTimeFormat } from "@/lib/date-format";

export const DEFAULT_INSTANCE_NAME = "SVNT Service Desk";
export const MAX_LOGO_BYTES = 512 * 1024;

/** Luxon weekday numbers (1 = Monday ... 7 = Sunday) for the start days on offer. */
export const WEEK_STARTS = { MONDAY: 1, SATURDAY: 6, SUNDAY: 7 } as const;
export type WeekStart = keyof typeof WEEK_STARTS;
export const WEEK_START_LABELS: Record<WeekStart, string> = { MONDAY: "Monday", SATURDAY: "Saturday", SUNDAY: "Sunday" };

export type Instance = SettingValue<"instance">;

export const instanceSettings = () => getSetting("instance");

/** The first weekday (luxon numbering) weeks start on. */
export async function firstWeekday() {
  return WEEK_STARTS[(await instanceSettings()).startOfWeek];
}

export const InstanceSchema = z.object({
  name: z.string().trim().min(1, { error: "Required." }).max(80, { error: "80 characters at most." }),
  description: z.string().trim().max(500).default(""),
  startOfWeek: z.enum(["MONDAY", "SATURDAY", "SUNDAY"]).default("MONDAY"),
  dateTimeFormat: z.enum(DATE_TIME_FORMATS).default("default"),
});

/** Brings this process's date and time format up to the saved one (each page and worker run). */
export async function refreshDateTimeFormat() {
  setDateTimeFormat((await instanceSettings()).dateTimeFormat);
}

/**
 * The image type of a logo from its first bytes (PNG, JPEG, GIF or WebP), or null. The
 * browser's claimed type is not trusted, and SVG is refused (it can carry scripts).
 */
export function sniffImage(b: Uint8Array): "image/png" | "image/jpeg" | "image/gif" | "image/webp" | null {
  const at = (i: number, ...bytes: number[]) => bytes.every((x, j) => b[i + j] === x);
  if (at(0, 0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a)) return "image/png";
  if (at(0, 0xff, 0xd8, 0xff)) return "image/jpeg";
  if (at(0, 0x47, 0x49, 0x46, 0x38)) return "image/gif";
  if (at(0, 0x52, 0x49, 0x46, 0x46) && at(8, 0x57, 0x45, 0x42, 0x50)) return "image/webp";
  return null;
}

export class InstanceError extends Error {
  constructor(
    message: string,
    public fieldErrors?: Record<string, string[]>,
  ) {
    super(message);
  }
}

/** Saves the settings; a new logo replaces the old one, `removeLogo` drops it. */
export async function saveInstance(given: z.input<typeof InstanceSchema>, logo: { name: string; data: Uint8Array } | null, removeLogo: boolean, actorId: string) {
  const input = InstanceSchema.parse(given);
  const current = await instanceSettings();
  let next: Instance["logo"] = removeLogo ? null : current.logo;
  if (logo && logo.data.length) {
    if (logo.data.length > MAX_LOGO_BYTES) throw new InstanceError("The logo is larger than 512 KB.", { logo: ["512 KB at most."] });
    const type = sniffImage(logo.data);
    if (!type) throw new InstanceError("Use a PNG, JPEG, GIF or WebP image.", { logo: ["Use a PNG, JPEG, GIF or WebP image."] });
    // Phase 432: scanned like any file from outside.
    const refusal = await bytesRefusal(logo.name, logo.data);
    if (refusal) throw new InstanceError(refusal, { logo: [refusal] });
    const stored = await saveBuffer(logo.name, type, Buffer.from(logo.data), { scan: false });
    next = { storageKey: stored.storageKey, mimeType: type };
  }
  await saveSetting("instance", { ...input, logo: next });
  setDateTimeFormat(input.dateTimeFormat);
  // The old file goes once the new setting is stored.
  if (current.logo && current.logo.storageKey !== next?.storageKey) {
    await removeFiles([{ storageKey: current.logo.storageKey, fileName: "logo", mimeType: current.logo.mimeType, size: 0 }]);
  }
  await audit({ actorId, action: "update", entityType: "Setting.instance", changes: { ...input, logo: next ? "set" : "none" } });
}

const escapeHtml = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

/** The name in a mail footer, marked so the outbox can put in the current name when it sends. */
export const nameSpan = (name = DEFAULT_INSTANCE_NAME) => `<span data-instance-name>${escapeHtml(name)}</span>`;

/** A mail's HTML with the instance name brought up to date. */
export const withInstanceName = (html: string, name: string) =>
  html.replace(/<span data-instance-name>[^<]*<\/span>/g, () => nameSpan(name));

/** The logo's address; the stored file's name in it makes a new logo load at once. */
export const logoUrl = (logo: { storageKey: string }) => `/instance-logo?v=${encodeURIComponent(logo.storageKey.split("/").pop() ?? "")}`;
