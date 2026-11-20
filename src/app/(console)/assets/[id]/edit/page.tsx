import { notFound } from "next/navigation";
import { FormScreen } from "@/components/screens";
import { loadAssetOptions } from "@/lib/assets/options";
import { oneAssetWhere } from "@/lib/assets/scope";
import { requireUser } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { saveAsset } from "../../actions";
import { AssetForm } from "../../asset-form";
import { RecordFieldInputs } from "@/components/record-field-inputs";
import { assetFieldDefs } from "@/lib/record-fields";
import { allowedAssetStates } from "@/lib/assets/life-cycle";
import { OverwriteBox } from "@/components/action-form";
import { seenMark, SEEN_FIELD } from "@/lib/edit-collisions";

export default async function EditAssetPage({ params }: PageProps<"/assets/[id]/edit">) {
  const user = await requireUser();
  const { id } = await params;
  const where = oneAssetWhere(user, "edit", id);
  // Phase 275: what this page has seen, taken before the asset is read (a change in between only asks).
  const seen = await seenMark("Asset", id);
  const asset = where
    ? await db.asset.findFirst({ where, include: { user: { select: { id: true, name: true, email: true } }, parent: { select: { tag: true } } } })
    : null;
  if (!asset) notFound();
  const allOptions = await loadAssetOptions();
  // The asset's life cycle limits the states offered (the current state always stays).
  const product = await db.product.findUnique({ where: { id: asset.productId }, select: { productTypeId: true } });
  const allowed = await db.$transaction((tx) => allowedAssetStates(tx, { stateId: asset.stateId, productTypeId: product?.productTypeId ?? null }, user.id));
  const options = allowed ? { ...allOptions, state: allOptions.state.filter((s) => allowed.includes(s.value)) } : allOptions;
  const back = `/assets/${id}`;
  return (
    <FormScreen
      title={`Edit ${asset.name}`}
      subtitle={asset.tag}
      back={back}
    >
      <AssetForm
        additional={
          <>
            <RecordFieldInputs defs={await assetFieldDefs(product?.productTypeId ?? null)} values={asset.customFields} typeId={product?.productTypeId} />
            <input type="hidden" name={SEEN_FIELD} value={seen.toISOString()} />
            <OverwriteBox href={back} />
          </>
        }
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
