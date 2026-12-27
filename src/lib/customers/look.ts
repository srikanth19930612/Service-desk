// Phase 503: a customer's own logo and colour. Its people see them in the portal in place of the
// desk's; the sign-in page and the mails keep the desk's own, since nobody is known there yet.
import { cache } from "react";
import { ACCENTS, type AccentKey } from "@/lib/appearance";
import { audit } from "@/lib/audit";
import { db } from "@/lib/db";
import { InstanceError, MAX_LOGO_BYTES, sniffImage } from "@/lib/instance";
import { bytesRefusal } from "@/lib/scan/service";
import { readStoredFile, removeFiles, saveBuffer } from "@/lib/storage";

export type CustomerLook = { id: string; logoKey: string | null; accent: AccentKey | null };

const accentOrNone = (v: string | null | undefined): AccentKey | null => (v && v in ACCENTS ? (v as AccentKey) : null);

/** The look of the customer a requester belongs to, or null (a technician, nobody's, or a customer switched off). */
export const customerLookOf = cache(async (userId: string): Promise<CustomerLook | null> => {
  const user = await db.user.findUnique({ where: { id: userId }, select: { userType: true, customer: { select: { id: true, isActive: true, logoKey: true, accent: true } } } });
  if (user?.userType !== "REQUESTER" || !user.customer?.isActive) return null;
  return { id: user.customer.id, logoKey: user.customer.logoKey, accent: accentOrNone(user.customer.accent) };
});

/** The address of a customer's logo; the stored file's name in it makes a new logo load at once. */
export const customerLogoUrl = (customerId: string, logoKey: string) => `/customer-logo/${customerId}?v=${encodeURIComponent(logoKey.split("/").pop() ?? "")}`;

/** The logo's bytes, for the route that has checked who asks. */
export async function readCustomerLogo(customerId: string): Promise<{ data: Buffer; type: string } | null> {
  const customer = await db.customer.findUnique({ where: { id: customerId }, select: { logoKey: true, logoType: true } });
  if (!customer?.logoKey || !customer.logoType) return null;
  try {
    return { data: await readStoredFile(customer.logoKey), type: customer.logoType };
  } catch {
    return null;
  }
}

/** Saves the colour ("" for the desk's own) and the logo: a new one replaces the old, `removeLogo` drops it. */
export async function saveCustomerLook(actorId: string, customerId: string, input: { accent: string; logo: { name: string; data: Uint8Array } | null; removeLogo: boolean }) {
  const customer = await db.customer.findUnique({ where: { id: customerId }, select: { logoKey: true, logoType: true } });
  if (!customer) throw new InstanceError("This customer no longer exists.");
  if (input.accent && !accentOrNone(input.accent)) throw new InstanceError("Choose one of the colours.", { accent: ["Choose one of the colours."] });
  let next = input.removeLogo ? { logoKey: null, logoType: null } : customer;
  if (input.logo?.data.length) {
    if (input.logo.data.length > MAX_LOGO_BYTES) throw new InstanceError("The logo is larger than 512 KB.", { logo: ["512 KB at most."] });
    const type = sniffImage(input.logo.data);
    if (!type) throw new InstanceError("Use a PNG, JPEG, GIF or WebP image.", { logo: ["Use a PNG, JPEG, GIF or WebP image."] });
    const refusal = await bytesRefusal(input.logo.name, input.logo.data);
    if (refusal) throw new InstanceError(refusal, { logo: [refusal] });
    const stored = await saveBuffer(input.logo.name, type, Buffer.from(input.logo.data), { scan: false });
    next = { logoKey: stored.storageKey, logoType: type };
  }
  const accent = accentOrNone(input.accent);
  await db.customer.update({ where: { id: customerId }, data: { accent, logoKey: next.logoKey, logoType: next.logoType } });
  await audit({ actorId, action: "update", entityType: "Customer", entityId: customerId, changes: { accent, logo: next.logoKey ? (next.logoKey === customer.logoKey ? "kept" : "new") : "none" } });
  // The old file goes once the new one is stored.
  if (customer.logoKey && customer.logoKey !== next.logoKey) await removeLogoFile(customer.logoKey, customer.logoType);
}

/** Takes a logo's file away, once no customer names it any more. */
export const removeLogoFile = (logoKey: string, logoType: string | null) => removeFiles([{ storageKey: logoKey, fileName: "logo", mimeType: logoType ?? "", size: 0 }]);