import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { ActionForm, ConfirmButton, FieldError } from "@/components/action-form";
import { Badge, ButtonLink, Card, Field, Input, PageHeader, Table, Td } from "@/components/ui";
import { assetWhereFor } from "@/lib/assets/scope";
import { can, requireUser } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { deleteGroupAction, removeMemberAction, saveGroupAction } from "../actions";

const LIMIT = 200;

export default async function AssetGroupPage({ params }: PageProps<"/assets/groups/[id]">) {
  const user = await requireUser();
  const scope = assetWhereFor(user, "view");
  if (!scope) redirect("/forbidden");
  const { id } = await params;
  const group = await db.assetGroup.findUnique({ where: { id } });
  if (!group) notFound();
  const [members, total] = await Promise.all([
    db.asset.findMany({
      where: { AND: [scope, { groups: { some: { groupId: id } } }] },
      orderBy: { tag: "asc" },
      take: LIMIT,
      include: { state: true, user: { select: { name: true } }, product: { select: { name: true } } },
    }),
    db.asset.count({ where: { AND: [scope, { groups: { some: { groupId: id } } }] } }),
  ]);
  const canEdit = can(user, "assets", "edit");
  return (
    <div className="space-y-4">
      <Link href="/assets/groups" className="text-sm text-indigo-700 hover:underline">
        ← Asset groups
      </Link>
      <PageHeader
        title={group.name}
        description={group.description ?? undefined}
        actions={
          <div className="flex flex-wrap gap-2">
            <ButtonLink href={`/assets?group=${group.id}`} variant="secondary">
              Open in the asset list
            </ButtonLink>
            <ButtonLink href={`/print/asset-labels?group=${group.id}`} variant="secondary" target="_blank">
              Print labels
            </ButtonLink>
            {canEdit ? <ConfirmButton action={deleteGroupAction.bind(null, group.id)} label="Delete group" variant="ghost" confirm="Delete this group? Its assets stay as they are." /> : null}
          </div>
        }
      />
      <p className="text-sm text-slate-500">
        {total} asset{total === 1 ? "" : "s"} you can see. To add more, select them in the asset list and choose Add to a group.
      </p>
      <Table head={["Tag", "Name", "Product", "State", "Assigned to", ""]} empty="No assets in this group yet.">
        {members.map((a) => (
          <tr key={a.id}>
            <Td className="text-slate-500">{a.tag}</Td>
            <Td>
              <Link href={`/assets/${a.id}`} className="font-medium text-indigo-700 hover:underline">
                {a.name}
              </Link>
            </Td>
            <Td>{a.product.name}</Td>
            <Td>
              <Badge color={a.state.color}>{a.state.name}</Badge>
            </Td>
            <Td>{a.user?.name ?? "—"}</Td>
            <Td>{canEdit ? <ConfirmButton action={removeMemberAction.bind(null, group.id, a.id)} label="Remove" variant="ghost" /> : null}</Td>
          </tr>
        ))}
      </Table>
      {canEdit ? (
        <Card className="max-w-xl p-4">
          <h2 className="mb-2 font-semibold">Rename</h2>
          <ActionForm action={saveGroupAction.bind(null, group.id)} className="space-y-3">
            <Field label="Group name" name="name">
              <Input name="name" defaultValue={group.name} maxLength={120} />
              <FieldError name="name" />
            </Field>
            <Field label="About this group" name="description">
              <Input name="description" defaultValue={group.description ?? ""} maxLength={1000} />
            </Field>
          </ActionForm>
        </Card>
      ) : null}
    </div>
  );
}
