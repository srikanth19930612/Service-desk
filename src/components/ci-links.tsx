// CIs linked to a problem or change, with what they impact. Console only.
import Link from "next/link";
import { ActionForm, FieldError } from "@/components/action-form";
import { Badge, Card, Field, Input, Table, Td } from "@/components/ui";
import { itsmCiAction, requestAssetAction } from "@/app/(console)/cmdb/actions";
import { assetWhereFor } from "@/lib/assets/scope";
import type { CurrentUser } from "@/lib/auth/session";
import type { CiOwnerKind } from "@/lib/cmdb/links";
import { CI_STATUS_LABEL, ciWhereFor, impactAnalysis } from "@/lib/cmdb/service";
import { db } from "@/lib/db";

export async function linkedCiIds(kind: CiOwnerKind, ownerId: string) {
  const live = { ci: { isDeleted: false } };
  const rows =
    kind === "problem"
      ? await db.problemCi.findMany({ where: { problemId: ownerId, ...live }, select: { ciId: true } })
      : kind === "change"
        ? await db.changeCi.findMany({ where: { changeId: ownerId, ...live }, select: { ciId: true } })
        : await db.releaseCi.findMany({ where: { releaseId: ownerId, ...live }, select: { ciId: true } });
  return rows.map((r) => r.ciId);
}

export async function CiLinksPanel({ kind, ownerId, canEdit, user, showImpact }: { kind: CiOwnerKind; ownerId: string; canEdit: boolean; user: CurrentUser; showImpact: boolean }) {
  const scope = ciWhereFor(user, "view");
  if (!scope) return <p className="text-sm text-slate-500">You do not have access to the CMDB.</p>;
  const ids = await linkedCiIds(kind, ownerId);
  const [cis, impact] = await Promise.all([
    db.ci.findMany({ where: { AND: [scope, { id: { in: ids } }] }, include: { ciType: true }, orderBy: { name: "asc" } }),
    showImpact && ids.length ? impactAnalysis(ids) : null,
  ]);
  const visibleImpact = impact
    ? new Set((await db.ci.findMany({ where: { AND: [scope, { id: { in: impact.impacted.map((i) => i.id) } }] }, select: { id: true } })).map((c) => c.id))
    : new Set<string>();
  return (
    <div className="space-y-4">
      <Table head={["CI", "Type", "Status", ""]} empty="No CIs linked.">
        {cis.map((c) => (
          <tr key={c.id}>
            <Td>
              <Link href={`/cmdb/${c.id}`} className="text-indigo-700 hover:underline">
                {c.name}
              </Link>
            </Td>
            <Td>{c.ciType.name}</Td>
            <Td>
              <Badge color={CI_STATUS_LABEL[c.status].color}>{CI_STATUS_LABEL[c.status].label}</Badge>
            </Td>
            <Td className="text-right">
              {canEdit ? (
                <ActionForm action={itsmCiAction.bind(null, kind, ownerId, false)} submitLabel="Unlink" className="inline">
                  <input type="hidden" name="ciId" value={c.id} />
                </ActionForm>
              ) : null}
            </Td>
          </tr>
        ))}
      </Table>
      {cis.length < ids.length ? <p className="text-xs text-slate-500">{ids.length - cis.length} more linked CIs are outside your access.</p> : null}
      {canEdit ? (
        <ActionForm action={itsmCiAction.bind(null, kind, ownerId, true)} submitLabel="Link CI" className="flex flex-wrap items-end gap-3">
          <Field label="CI name" name="ci" id={`${kind}-ci-name`}>
            <Input name="ci" id={`${kind}-ci-name`} className="w-64" />
            <FieldError name="ci" />
          </Field>
        </ActionForm>
      ) : null}
      {impact ? (
        <Card className="p-4" data-testid="impacted-cis">
          <h3 className="mb-2 text-sm font-semibold">Also affected if these CIs go down</h3>
          {impact.impacted.length === 0 ? (
            <p className="text-sm text-slate-500">Nothing depends on them.</p>
          ) : (
            <ul className="space-y-1 text-sm">
              {impact.impacted
                .filter((i) => visibleImpact.has(i.id))
                .map((i) => (
                  <li key={i.id}>
                    <Link href={`/cmdb/${i.id}`} className="text-indigo-700 hover:underline">
                      {i.ci.name}
                    </Link>{" "}
                    <span className="text-xs text-slate-500">
                      {i.ci.ciType.name} · {i.depth} step{i.depth === 1 ? "" : "s"} away
                    </span>
                  </li>
                ))}
            </ul>
          )}
          {impact.truncated ? <p className="mt-2 text-xs text-amber-700">The list was cut short.</p> : null}
        </Card>
      ) : null}
    </div>
  );
}

/** Console only: assets mentioned in a request. */
export async function RequestAssetsPanel({ requestId, canEdit, user }: { requestId: string; canEdit: boolean; user: CurrentUser }) {
  const scope = assetWhereFor(user, "view");
  if (!scope) return null;
  const links = await db.requestAsset.findMany({ where: { requestId, asset: scope }, include: { asset: { include: { state: true } } } });
  return (
    <Card className="p-4">
      <h2 className="mb-3 font-semibold">Assets</h2>
      {links.length ? (
        <ul className="mb-3 space-y-1 text-sm">
          {links.map((l) => (
            <li key={l.assetId} className="flex flex-wrap items-center gap-2">
              <Link href={`/assets/${l.assetId}`} className="text-indigo-700 hover:underline">
                {l.asset.tag} {l.asset.name}
              </Link>
              <Badge color={l.asset.state.color}>{l.asset.state.name}</Badge>
              {canEdit ? (
                <ActionForm action={requestAssetAction.bind(null, requestId, false)} submitLabel="Unlink" className="inline">
                  <input type="hidden" name="assetId" value={l.assetId} />
                </ActionForm>
              ) : null}
            </li>
          ))}
        </ul>
      ) : (
        <p className="mb-3 text-sm text-slate-500">No assets linked.</p>
      )}
      {canEdit ? (
        <ActionForm action={requestAssetAction.bind(null, requestId, true)} submitLabel="Link asset" className="flex flex-wrap items-end gap-3">
          <Field label="Asset tag" name="assetTag" id="request-asset-tag">
            <Input name="assetTag" id="request-asset-tag" placeholder="AST-12" className="w-40" />
            <FieldError name="assetTag" />
          </Field>
        </ActionForm>
      ) : null}
    </Card>
  );
}

