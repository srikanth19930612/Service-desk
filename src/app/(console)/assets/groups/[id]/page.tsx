import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { ConfirmButton } from "@/components/action-form";
import { Badge, ButtonLink, Card, PageHeader, Table, Td } from "@/components/ui";
import { groupWhere, parseCriteria } from "@/lib/assets/groups";
import { loadAssetOptions } from "@/lib/assets/options";
import { assetWhereFor } from "@/lib/assets/scope";
import { can, requireUser } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { deleteGroupAction, removeMemberAction, saveGroupAction } from "../actions";
import { GroupForm } from "../group-form";

const LIMIT = 200;

export default async function AssetGroupPage({ params }: PageProps<"/assets/groups/[id]">) {
  const user = await requireUser();
  const scope = assetWhereFor(user, "view");
  if (!scope) redirect("/forbidden");
  const { id } = await params;
  const group = await db.assetGroup.findUnique({ where: { id } });
  if (!group) notFound();
  const canEditGroups = can(user, "assets", "edit");
  const [members, total, options] = await Promise.all([
    db.asset.findMany({
      where: { AND: [scope, groupWhere(group)] },
      orderBy: { tag: "asc" },
      take: LIMIT,
      include: { state: true, user: { select: { name: true } }, product: { select: { name: true } } },
    }),
    db.asset.count({ where: { AND: [scope, groupWhere(group)] } }),
    canEditGroups ? loadAssetOptions() : null,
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
        {total} asset{total === 1 ? "" : "s"} you can see.{" "}
        {group.kind === "DYNAMIC" ? "This group is dynamic: assets join and leave it as they meet its conditions." : "To add more, select them in the asset list and choose Add to a group."}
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
            <Td>{canEdit && group.kind === "STATIC" ? <ConfirmButton action={removeMemberAction.bind(null, group.id, a.id)} label="Remove" variant="ghost" /> : null}</Td>
          </tr>
        ))}
      </Table>
      {canEdit ? (
        <Card className="max-w-xl p-4">
          <h2 className="mb-2 font-semibold">Group settings</h2>
          {options ? <GroupForm action={saveGroupAction.bind(null, group.id)} values={{ ...group, criteria: parseCriteria(group.criteria) }} options={options} submitLabel="Save" /> : null}
        </Card>
      ) : null}
    </div>
  );
}
