import { notFound } from "next/navigation";
import { FormScreen } from "@/components/screens";
import { ButtonLink } from "@/components/ui";
import { loadAssetOptions } from "@/lib/assets/options";
import { oneAssetWhere } from "@/lib/assets/scope";
import { requireUser } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { saveAsset } from "../../actions";
import { AssetForm } from "../../asset-form";
import { RecordFieldInputs } from "@/components/record-field-inputs";
import { recordFieldDefs } from "@/lib/record-fields";

export default async function EditAssetPage({ params }: PageProps<"/assets/[id]/edit">) {
  const user = await requireUser();
  const { id } = await params;
  const where = oneAssetWhere(user, "edit", id);
  const asset = where
    ? await db.asset.findFirst({ where, include: { user: { select: { id: true, name: true, email: true } }, parent: { select: { tag: true } } } })
    : null;
  if (!asset) notFound();
  const options = await loadAssetOptions();
  const back = `/assets/${id}`;
  return (
    <FormScreen
      title={`Edit ${asset.name}`}
      subtitle={asset.tag}
      right={
        <ButtonLink href={back} variant="secondary">
          Cancel
        </ButtonLink>
      }
    >
      <AssetForm
        additional={<RecordFieldInputs defs={await recordFieldDefs("ASSET")} values={asset.customFields} />}
        action={saveAsset.bind(null, id)}
        options={options}
        values={asset}
        user={asset.user}
        parentTag={asset.parent?.tag ?? null}
        submitLabel="Save changes"
        cancelHref={back}
      />
    </FormScreen>
  );
}
