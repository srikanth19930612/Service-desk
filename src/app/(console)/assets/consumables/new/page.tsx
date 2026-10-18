import { redirect } from "next/navigation";
import { PageHeader } from "@/components/ui";
import { loadAssetOptions } from "@/lib/assets/options";
import { can, requireUser } from "@/lib/auth/session";
import { saveConsumableAction } from "../actions";
import { ConsumableForm } from "../consumable-form";

export default async function NewConsumablePage() {
  const user = await requireUser();
  if (!can(user, "assets", "create")) redirect("/forbidden");
  const options = await loadAssetOptions();
  return (
    <div>
      <PageHeader back={{ href: "/assets/consumables", label: "Consumables" }} title="New consumable" description="It starts with no stock. Receive stock on its page once it is saved." />
      <ConsumableForm action={saveConsumableAction.bind(null, null)} values={{}} sites={options.site} vendors={options.vendor} submitLabel="Create consumable" />
    </div>
  );
}
