import { redirect } from "next/navigation";
import { PageHeader } from "@/components/ui";
import { loadAssetOptions } from "@/lib/assets/options";
import { can, requireUser } from "@/lib/auth/session";
import { saveAsset } from "../actions";
import { AssetForm } from "../asset-form";
import { RecordFieldInputs } from "@/components/record-field-inputs";
import { recordFieldDefs } from "@/lib/record-fields";

export default async function NewAssetPage() {
  const user = await requireUser();
  if (!can(user, "assets", "create")) redirect("/forbidden");
  const options = await loadAssetOptions();
  return (
    <div>
      <PageHeader back={{ href: "/assets", label: "Assets" }} title="New asset" />
      <AssetForm
        additional={<RecordFieldInputs defs={await recordFieldDefs("ASSET")} values={{}} />} action={saveAsset.bind(null, null)} options={options} values={{}} user={null} parentTag={null} submitLabel="Add asset" />
    </div>
  );
}
