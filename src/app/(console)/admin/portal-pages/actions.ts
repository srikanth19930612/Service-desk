"use server";

// Phase 344: portal home pages (Setup › Self-service portal › Portal home pages).
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import * as z from "zod";
import { audit } from "@/lib/audit";
import { requireAdmin } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { dbErrorToState, parseForm, zCheckbox, zIdList, zOptionalText, zText, type FormState } from "@/lib/form";
import { PORTAL_WIDGET_KEYS, widgetsFromPositions } from "@/lib/portal-pages";

const AREA = "admin.portal";
const zPosition = z.enum(["", ...PORTAL_WIDGET_KEYS.map((_, i) => String(i + 1))]).optional();

const PageSchema = z.object({
  name: zText(100),
  description: zOptionalText(500),
  userGroupIds: zIdList,
  customerIds: zIdList,
  sortOrder: z.coerce.number().int().min(0).max(9999).default(0),
  columns: z.coerce.number().int().min(1, { error: "Choose 1 to 4 columns." }).max(4, { error: "Choose 1 to 4 columns." }),
  isActive: zCheckbox,
  showBanner: zCheckbox,
  showTiles: zCheckbox,
  ...Object.fromEntries(PORTAL_WIDGET_KEYS.map((k) => [`pos_${k}`, zPosition])),
});

function refresh() {
  revalidatePath("/admin/portal-pages");
  revalidatePath("/portal");
}

export async function savePortalPage(id: string | null, _: FormState, formData: FormData): Promise<FormState> {
  const admin = await requireAdmin(AREA);
  const parsed = parseForm(PageSchema, formData);
  if (!parsed.ok) return parsed.state;
  const d = parsed.data as z.infer<typeof PageSchema> & Record<string, unknown>;
  const widgets = widgetsFromPositions(d);
  const existing = id ? await db.portalPage.findUnique({ where: { id }, select: { isDefault: true } }) : null;
  if (id && !existing) return { error: "This page no longer exists." };
  // Only groups and customers that still exist; the default page reaches everyone, so it keeps none.
  const groups = existing?.isDefault || d.userGroupIds.length === 0 ? [] : (await db.userGroup.findMany({ where: { id: { in: d.userGroupIds } }, select: { id: true } })).map((g) => g.id);
  const customers = existing?.isDefault || d.customerIds.length === 0 ? [] : (await db.customer.findMany({ where: { id: { in: d.customerIds } }, select: { id: true } })).map((c) => c.id);
  const data = {
    name: d.name,
    description: d.description,
    userGroupIds: groups,
    customerIds: customers,
    sortOrder: d.sortOrder,
    columns: d.columns,
    isActive: d.isActive,
    showBanner: d.showBanner,
    showTiles: d.showTiles,
    widgets,
  };
  try {
    const page = id ? await db.portalPage.update({ where: { id }, data }) : await db.portalPage.create({ data });
    await audit({ actorId: admin.id, action: id ? "update" : "create", entityType: "PortalPage", entityId: page.id, changes: data });
  } catch (err) {
    return dbErrorToState(err);
  }
  refresh();
  redirect("/admin/portal-pages");
}

export async function togglePortalPage(id: string): Promise<FormState> {
  const admin = await requireAdmin(AREA);
  const row = await db.portalPage.findUnique({ where: { id }, select: { isActive: true } });
  if (!row) return { error: "This page no longer exists." };
  await db.portalPage.update({ where: { id }, data: { isActive: !row.isActive } });
  await audit({ actorId: admin.id, action: "update", entityType: "PortalPage", entityId: id, changes: { isActive: !row.isActive } });
  refresh();
  return { ok: true };
}

/** Makes the page the one for everyone no other page matches; as in the reference, its groups (and customers) go. */
export async function setDefaultPortalPage(id: string): Promise<FormState> {
  const admin = await requireAdmin(AREA);
  try {
    await db.$transaction([
      db.portalPage.updateMany({ where: { isDefault: true, id: { not: id } }, data: { isDefault: false } }),
      db.portalPage.update({ where: { id }, data: { isDefault: true, userGroupIds: [], customerIds: [] } }),
    ]);
  } catch (err) {
    return dbErrorToState(err);
  }
  await audit({ actorId: admin.id, action: "update", entityType: "PortalPage", entityId: id, changes: { isDefault: true, userGroupIds: [], customerIds: [] } });
  refresh();
  return { ok: true, message: "Set as the default page." };
}

/** Stops the page being the default: it then reaches nobody until it is shared with groups or customers. */
export async function clearDefaultPortalPage(id: string): Promise<FormState> {
  const admin = await requireAdmin(AREA);
  await db.portalPage.updateMany({ where: { id }, data: { isDefault: false } });
  await audit({ actorId: admin.id, action: "update", entityType: "PortalPage", entityId: id, changes: { isDefault: false } });
  refresh();
  return { ok: true };
}

/** A copy, switched off and not the default, so it changes nobody's home until it is set up. */
export async function copyPortalPage(id: string): Promise<FormState> {
  const admin = await requireAdmin(AREA);
  const src = await db.portalPage.findUnique({ where: { id } });
  if (!src) return { error: "This page no longer exists." };
  const taken = new Set((await db.portalPage.findMany({ where: { name: { startsWith: `Copy of ${src.name}` } }, select: { name: true } })).map((p) => p.name));
  let name = `Copy of ${src.name}`.slice(0, 100);
  for (let n = 2; taken.has(name); n++) name = `Copy of ${src.name} (${n})`.slice(0, 100);
  const copy = await db.portalPage.create({
    data: {
      name,
      description: src.description,
      userGroupIds: src.userGroupIds,
      customerIds: src.customerIds,
      sortOrder: src.sortOrder,
      columns: src.columns,
      widgets: src.widgets,
      showBanner: src.showBanner,
      showTiles: src.showTiles,
      isActive: false,
      isDefault: false,
    },
  });
  await audit({ actorId: admin.id, action: "create", entityType: "PortalPage", entityId: copy.id, changes: { copiedFrom: id, name } });
  refresh();
  return { ok: true, message: `Copied as "${name}" (switched off).` };
}

export async function deletePortalPage(id: string): Promise<FormState> {
  const admin = await requireAdmin(AREA);
  await db.portalPage.deleteMany({ where: { id } });
  await audit({ actorId: admin.id, action: "delete", entityType: "PortalPage", entityId: id });
  refresh();
  redirect("/admin/portal-pages");
}
