import { notFound, redirect } from "next/navigation";
import { ActionForm, FieldError } from "@/components/action-form";
import { FormScreen } from "@/components/screens";
import { ButtonLink, Card, Field, Textarea } from "@/components/ui";
import { oneAssetWhere } from "@/lib/assets/scope";
import { can, requireUser } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { copyAssetAction } from "../../actions";

export default async function CopyAssetPage({ params }: PageProps<"/assets/[id]/copy">) {
  const user = await requireUser();
  if (!can(user, "assets", "create")) redirect("/forbidden");
  const { id } = await params;
  const where = oneAssetWhere(user, "view", id);
  const asset = where ? await db.asset.findFirst({ where, select: { id: true, name: true, tag: true, isDeleted: true } }) : null;
  if (!asset || asset.isDeleted) notFound();
  return (
    <FormScreen
      title={`Copy ${asset.name}`}
      subtitle="Each copy gets the same product, vendor, costs and details, and its own tag. Serial numbers, network addresses and the assigned user are left empty."
      right={
        <ButtonLink href={`/assets/${id}`} variant="secondary">
          Cancel
        </ButtonLink>
      }
    >
      <Card className="max-w-2xl p-5">
        <ActionForm action={copyAssetAction.bind(null, id)} submitLabel="Create copies">
          <Field label="Names of the copies" name="names" hint="One per line; one copy is made for each name (up to 50).">
            <Textarea name="names" rows={6} defaultValue={`${asset.name} (copy)`} />
            <FieldError name="names" />
          </Field>
        </ActionForm>
      </Card>
    </FormScreen>
  );
}
