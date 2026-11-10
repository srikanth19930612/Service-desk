// Assets involved in a problem, change or release, with link and unlink. Console only.
import Link from "next/link";
import { ActionForm, FieldError } from "@/components/action-form";
import { Badge, Field, Input, Table, Td } from "@/components/ui";
import { itsmAssetAction } from "@/app/(console)/cmdb/actions";
import { linkedAssetIds, type AssetOwnerKind } from "@/lib/assets/links";
import { assetWhereFor } from "@/lib/assets/scope";
import type { CurrentUser } from "@/lib/auth/session";
import { db } from "@/lib/db";

export async function AssetLinksPanel({ kind, ownerId, canEdit, user }: { kind: AssetOwnerKind; ownerId: string; canEdit: boolean; user: CurrentUser }) {
  const scope = assetWhereFor(user, "view");
  if (!scope) return <p className="text-sm text-slate-500">You do not have access to assets.</p>;
  const ids = await linkedAssetIds(kind, ownerId);
  const assets = await db.asset.findMany({
    where: { AND: [scope, { id: { in: ids } }] },
    include: { state: true, product: { select: { name: true } }, user: { select: { name: true } } },
    orderBy: { tag: "asc" },
  });
  return (
    <div className="space-y-4">
      <Table head={["Asset", "Product", "State", "Assigned to", ""]} empty="No assets involved.">
        {assets.map((a) => (
          <tr key={a.id}>
            <Td>
              <Link href={`/assets/${a.id}`} className="text-indigo-700 hover:underline">
                {a.tag} {a.name}
              </Link>
            </Td>
            <Td>{a.product.name}</Td>
            <Td>
              <Badge color={a.state.color}>{a.state.name}</Badge>
            </Td>
            <Td>{a.user?.name ?? "—"}</Td>
            <Td className="text-right">
              {canEdit ? (
                <ActionForm action={itsmAssetAction.bind(null, kind, ownerId, false)} submitLabel="Unlink" className="inline">
                  <input type="hidden" name="assetId" value={a.id} />
                </ActionForm>
              ) : null}
            </Td>
          </tr>
        ))}
      </Table>
      {assets.length < ids.length ? <p className="text-xs text-slate-500">{ids.length - assets.length} more linked assets are outside your access.</p> : null}
      {canEdit ? (
        <ActionForm action={itsmAssetAction.bind(null, kind, ownerId, true)} submitLabel="Link asset" className="flex flex-wrap items-end gap-3">
          <Field label="Asset tag" name="assetTag" id={`${kind}-asset-tag`}>
            <Input name="assetTag" id={`${kind}-asset-tag`} placeholder="AST-12" className="w-40" />
            <FieldError name="assetTag" />
          </Field>
        </ActionForm>
      ) : null}
    </div>
  );
}
