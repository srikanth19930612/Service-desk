import Link from "next/link";
import { redirect } from "next/navigation";
import { PageHeader } from "@/components/ui";
import { can, requireUser } from "@/lib/auth/session";
import { loadPurchaseOptions } from "@/lib/purchases/options";
import { savePurchaseAction } from "../actions";
import { PurchaseForm } from "../purchase-form";

export default async function NewPurchasePage() {
  const user = await requireUser();
  if (!can(user, "purchases", "create")) redirect("/forbidden");
  return (
    <div>
      <Link href="/purchases" className="text-sm text-indigo-700 hover:underline">
        ← Purchase orders
      </Link>
      <PageHeader title="New purchase order" description="Saved as a draft; send it for approval from the order page." />
      <PurchaseForm action={savePurchaseAction.bind(null, null)} options={await loadPurchaseOptions()} values={{}} lines={[]} submitLabel="Save draft" />
    </div>
  );
}
