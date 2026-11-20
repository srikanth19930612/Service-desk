"use server";

import { redirect } from "next/navigation";
import { can, requireUser } from "@/lib/auth/session";
import type { FormState } from "@/lib/form";
import { PurchaseError } from "@/lib/purchases/service";
import { startRestockOrders } from "@/lib/replenishment";

export async function restockAction(_: FormState, formData: FormData): Promise<FormState> {
  const user = await requireUser();
  if (!can(user, "purchases", "create")) return { error: "You cannot raise purchase orders." };
  const ids = formData.getAll("ids").map(String);
  if (!ids.length) return { error: "Tick the consumables to order." };
  let orders: string[];
  try {
    orders = await startRestockOrders(user, ids);
  } catch (err) {
    // Phase 277: a vendor's order over the most lines an order holds is refused in words, not with an error page.
    if (err instanceof PurchaseError) return { error: `${err.message} Tick fewer consumables of one vendor at a time.` };
    throw err;
  }
  if (!orders.length) return { error: "Those consumables no longer need restocking." };
  redirect(orders.length === 1 ? `/purchases/${orders[0]}` : "/purchases");
}
