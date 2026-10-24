import { redirect } from "next/navigation";
import { FormScreen } from "@/components/screens";
import { Button, Card, Select } from "@/components/ui";
import { loadAssetOptions } from "@/lib/assets/options";
import { can, requireUser } from "@/lib/auth/session";
import { saveAsset } from "../actions";
import { AssetForm } from "../asset-form";
import { RecordFieldInputs } from "@/components/record-field-inputs";
import { assetFieldDefs } from "@/lib/record-fields";

export default async function NewAssetPage({ searchParams }: PageProps<"/assets/new">) {
  const user = await requireUser();
  if (!can(user, "assets", "create")) redirect("/forbidden");
  const options = await loadAssetOptions();
  // As in the reference, the product type comes first: the form then offers that type's
  // products and shows its own fields besides those for every asset.
  const asked = (await searchParams).type;
  const type = typeof asked === "string" ? options.productType.find((t) => t.value === asked) : undefined;
  const products = type ? options.product.filter((p) => p.typeId === type.value) : options.product;
  return (
    <FormScreen title={type ? `New asset: ${type.label}` : "New asset"} back="/assets">
      <Card className="mb-5 max-w-3xl p-4">
        <form method="get" className="flex flex-wrap items-end gap-3">
          <label className="text-sm">
            <span className="mb-1 block font-medium text-slate-700">Type of asset to add</span>
            <Select name="type" placeholder="— Any —" defaultValue={type?.value ?? ""} options={options.productType} />
          </label>
          <Button type="submit" variant="secondary">
            Show its fields
          </Button>
        </form>
        <p className="mt-2 text-xs text-slate-500">Each product type can have its own fields. Choose the type to see them and its products.</p>
      </Card>
      <AssetForm
        key={type?.value ?? "any"}
        additional={<RecordFieldInputs defs={await assetFieldDefs(type?.value ?? null)} values={{}} typeId={type?.value} />}
        action={saveAsset.bind(null, null)}
        options={{ ...options, product: products }}
        values={{}}
        user={null}
        parentTag={null}
        submitLabel="Add asset"
        cancelHref="/assets"
      />
    </FormScreen>
  );
}
