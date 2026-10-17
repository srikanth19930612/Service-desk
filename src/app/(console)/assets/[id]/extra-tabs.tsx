// Software, CMDB and request tabs on the asset page.
import Link from "next/link";
import { ActionForm, ConfirmButton, FieldError } from "@/components/action-form";
import { Badge, Card, Field, Input, Select, Table, Td } from "@/components/ui";
import type { CurrentUser } from "@/lib/auth/session";
import { CI_STATUS_LABEL, ciWhereFor } from "@/lib/cmdb/service";
import { db } from "@/lib/db";
import { formatRef } from "@/lib/requests/ref";
import { requestWhereFor } from "@/lib/requests/scope";
import { getSetting } from "@/lib/settings";
import { formatDateTime } from "@/lib/time";
import { addAssetToCmdbAction } from "../../cmdb/actions";
import { addInstallationAction, removeInstallationAction } from "../software/actions";

export async function AssetSoftwareTab({ assetId, canEdit }: { assetId: string; canEdit: boolean }) {
  const [installs, seats, software] = await Promise.all([
    db.softwareInstallation.findMany({ where: { assetId }, include: { software: true }, orderBy: { software: { name: "asc" } } }),
    db.licenseAllocation.findMany({ where: { assetId }, include: { license: { include: { software: { select: { name: true } } } } } }),
    db.software.findMany({ where: { isActive: true }, orderBy: { name: "asc" } }),
  ]);
  return (
    <div className="space-y-6">
      <section className="space-y-3">
        <h2 className="font-semibold">Installed software</h2>
        <Table head={["Software", "Version", "Category", "Recorded", ""]} empty="No software recorded.">
          {installs.map((i) => (
            <tr key={i.id}>
              <Td>{i.software.name}</Td>
              <Td>{i.version ?? "—"}</Td>
              <Td>
                {i.software.category === "PROHIBITED" ? <Badge color="#dc2626">Not allowed</Badge> : i.software.category === "FREEWARE" ? "Free" : "Needs a licence"}
              </Td>
              <Td>{i.installedAt ? formatDateTime(i.installedAt) : "—"}</Td>
              <Td className="text-right">{canEdit ? <ConfirmButton action={removeInstallationAction.bind(null, assetId, i.id)} label="Remove" variant="ghost" /> : null}</Td>
            </tr>
          ))}
        </Table>
        {canEdit ? (
          <ActionForm action={addInstallationAction.bind(null, assetId)} submitLabel="Record software" className="flex flex-wrap items-end gap-3">
            <Field label="Software" name="softwareId">
              <Select name="softwareId" options={software.map((s) => ({ value: s.id, label: s.name }))} placeholder="— Select —" />
            </Field>
            <Field label="Version" name="version">
              <Input name="version" className="w-32" />
            </Field>
          </ActionForm>
        ) : null}
      </section>
      <section className="space-y-2">
        <h2 className="font-semibold">Licence seats</h2>
        {seats.length ? (
          <ul className="space-y-1 text-sm">
            {seats.map((s) => (
              <li key={s.id}>
                <Link href={`/assets/software/licenses/${s.licenseId}`} className="text-indigo-700 hover:underline">
                  {s.license.software.name}: {s.license.name}
                </Link>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-sm text-slate-500">No licence seats. Give one from the licence page.</p>
        )}
      </section>
    </div>
  );
}

export async function AssetCmdbTab({ asset, canEdit, user }: { asset: { id: string }; canEdit: boolean; user: CurrentUser }) {
  const scope = ciWhereFor(user, "view");
  const [ci, types] = await Promise.all([
    scope ? db.ci.findFirst({ where: { AND: [scope, { assetId: asset.id }] }, include: { ciType: true, _count: { select: { outgoing: true, incoming: true } } } }) : null,
    db.ciType.findMany({ where: { isActive: true }, orderBy: { name: "asc" } }),
  ]);
  if (ci) {
    return (
      <Card className="p-4 text-sm">
        <p>
          This asset is the CI{" "}
          <Link href={`/cmdb/${ci.id}`} className="font-medium text-indigo-700 hover:underline">
            {ci.name}
          </Link>{" "}
          ({ci.ciType.name}) <Badge color={CI_STATUS_LABEL[ci.status].color}>{CI_STATUS_LABEL[ci.status].label}</Badge>
        </p>
        <p className="mt-1 text-slate-500">{ci._count.outgoing + ci._count.incoming} relationships.</p>
      </Card>
    );
  }
  return (
    <Card className="p-4">
      <p className="mb-3 text-sm text-slate-600">Not in the CMDB. Add it to map what depends on it.</p>
      {canEdit ? (
        <ActionForm action={addAssetToCmdbAction.bind(null, asset.id)} submitLabel="Add to CMDB" className="flex flex-wrap items-end gap-3">
          <Field label="CI type" name="ciTypeId">
            <Select name="ciTypeId" options={types.map((t) => ({ value: t.id, label: t.name }))} placeholder="— Select —" />
            <FieldError name="ciTypeId" />
          </Field>
        </ActionForm>
      ) : null}
    </Card>
  );
}

export async function AssetRequestsTab({ assetId, user }: { assetId: string; canEdit: boolean; user: CurrentUser }) {
  const scope = requestWhereFor(user, "view");
  const [links, prefixes] = await Promise.all([
    scope ? db.requestAsset.findMany({ where: { assetId, request: scope }, include: { request: { include: { status: true } } }, orderBy: { createdAt: "desc" }, take: 100 }) : [],
    getSetting("requests"),
  ]);
  return (
    <Table head={["Request", "Subject", "Status", "Raised"]} empty="No requests mention this asset. Link one from the request's details tab.">
      {links.map((l) => (
        <tr key={l.requestId}>
          <Td>
            <Link href={`/requests/${l.request.number}`} className="text-indigo-700 hover:underline">
              {formatRef(l.request, prefixes)}
            </Link>
          </Td>
          <Td>{l.request.subject}</Td>
          <Td>
            <Badge color={l.request.status.color}>{l.request.status.name}</Badge>
          </Td>
          <Td>{formatDateTime(l.request.createdAt)}</Td>
        </tr>
      ))}
    </Table>
  );
}
