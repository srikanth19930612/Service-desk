"use server";

import { redirect } from "next/navigation";
import { can, requireUser } from "@/lib/auth/session";
import type { FormState } from "@/lib/form";
import { startRestockOrders } from "@/lib/replenishment";

export async function restockAction(_: FormState, formData: FormData): Promise<FormState> {
  const user = await requireUser();
  if (!can(user, "purchases", "create")) return { error: "You cannot raise purchase orders." };
  const ids = formData.getAll("ids").map(String);
  if (!ids.length) return { error: "Tick the consumables to order." };
  const orders = await startRestockOrders(user, ids);
  if (!orders.length) return { error: "Those consumables no longer need restocking." };
  redirect(orders.length === 1 ? `/purchases/${orders[0]}` : "/purchases");
}
