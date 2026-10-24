"use server";

import { revalidatePath } from "next/cache";
import { requireAdmin } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { formToObject, type FormState } from "@/lib/form";
import { deleteVendorItem, saveVendorItem, VendorItemError } from "@/lib/purchases/vendor-items";

/** Where a price shows: its product's or service's page, and its vendor's. */
async function revalidateFor(row: { productId: string | null; serviceId: string | null; vendorId: string }) {
  revalidatePath(row.productId ? `/admin/lookups/products/${row.productId}` : `/admin/lookups/services/${row.serviceId}`);
  revalidatePath(`/admin/lookups/vendors/${row.vendorId}`);
}

export async function saveVendorItemAction(id: string | null, item: { productId: string } | { serviceId: string }, _: FormState, formData: FormData): Promise<FormState> {
  const admin = await requireAdmin("admin.assets");
  const raw = formToObject(formData);
  try {
    const row = await saveVendorItem(
      id,
      {
        vendorId: String(raw.vendorId ?? ""),
        productId: "productId" in item ? item.productId : null,
        serviceId: "serviceId" in item ? item.serviceId : null,
        price: raw.price as string,
        taxRate: raw.taxRate as string,
        years: raw.years as string,
        months: raw.months as string,
        maintenanceVendorId: raw.maintenanceVendorId as string,
        comments: raw.comments as string,
      },
      admin.id,
    );
    await revalidateFor(row);
  } catch (err) {
    if (err instanceof VendorItemError) return { error: err.message, fieldErrors: err.fieldErrors };
    throw err;
  }
  return { ok: true, message: id ? "Price saved." : "Vendor associated." };
}

export async function deleteVendorItemAction(id: string): Promise<FormState> {
  const admin = await requireAdmin("admin.assets");
  const row = await db.vendorItem.findUnique({ where: { id }, select: { productId: true, serviceId: true, vendorId: true } });
  await deleteVendorItem(id, admin.id);
  if (row) await revalidateFor(row);
  return { ok: true };
}
