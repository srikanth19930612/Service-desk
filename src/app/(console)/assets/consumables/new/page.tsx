import { redirect } from "next/navigation";
import { FormScreen } from "@/components/screens";
import { ButtonLink } from "@/components/ui";
import { loadAssetOptions } from "@/lib/assets/options";
import { can, requireUser } from "@/lib/auth/session";
import { saveConsumableAction } from "../actions";
import { ConsumableForm } from "../consumable-form";

export default async function NewConsumablePage() {
  const user = await requireUser();
  if (!can(user, "assets", "create")) redirect("/forbidden");
  const options = await loadAssetOptions();
  return (
    <FormScreen
      title="New consumable"
      subtitle="It starts with no stock. Receive stock on its page once it is saved."
      right={
        <ButtonLink href="/assets/consumables" variant="secondary">
          Cancel
        </ButtonLink>
      }
    >
      <ConsumableForm action={saveConsumableAction.bind(null, null)} values={{}} sites={options.site} vendors={options.vendor} submitLabel="Create consumable" cancelHref="/assets/consumables" />
    </FormScreen>
  );
}
