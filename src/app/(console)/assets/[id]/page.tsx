import { trackView } from "@/lib/recent";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ActionForm, ConfirmButton, FieldError } from "@/components/action-form";
import { Badge, ButtonLink, Card, Field, Input, Table, Td } from "@/components/ui";
import { UserPicker } from "@/components/user-picker";
import { HistoryTab } from "@/components/work-tabs";
import { assetWhereFor } from "@/lib/assets/scope";
import { decimal } from "@/lib/assets/service";
import { bookValue, DEPRECIATION_LABEL } from "@/lib/assets/value";
import { requireUser } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { getSetting } from "@/lib/settings";
import { daysAgo, formatDateTime } from "@/lib/time";
import { assignAction, lendAction, restoreAssetAction, returnAction, returnLoanAction, trashAssetAction } from "../actions";
import { AssetCmdbTab, AssetRequestsTab, AssetSoftwareTab } from "./extra-tabs";
import { RecordFieldValues } from "@/components/record-field-inputs";

const TABS = [
  ["details", "Details"],
  ["components", "Components"],
  ["loans", "Loans"],
  ["software", "Software"],
  ["cmdb", "CMDB"],
  ["requests", "Requests"],
  ["history", "History"],
] as const;

const HISTORY_LABELS: Record<string, string> = {
  "asset.created": "Asset added",
  "asset.updated": "Updated",
  "asset.lent": "Lent",
  "asset.loan_returned": "Loan returned",
  "asset.acknowledged": "Receipt confirmed by the user",
  "asset.disputed": "User says they did not receive it",
  "asset.trashed": "Moved to trash",
  "asset.restored": "Restored from trash",
  "asset.license_allocated": "Licence seat given",
  "asset.license_released": "Licence seat released",
  "asset.software_added": "Software recorded",
  "asset.software_removed": "Software removed",
  "asset.ci_created": "Added to the CMDB",
  "asset.request_linked": "Request linked",
  "asset.request_unlinked": "Request unlinked",
  "asset.grouped": "Added to a group",
  "asset.ungrouped": "Removed from a group",
  "asset.audited": "Physical audit",
};

const money = (n: number | null) => (n === null ? "—" : n.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 }));
const day = (d: Date | null) => (d ? formatDateTime(d).split(",")[0] : "—");

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div>
      <dt className="text-xs text-slate-500">{label}</dt>
      <dd className="text-sm">{children || "—"}</dd>
    </div>
  );
}

export default async function AssetPage({ params, searchParams }: PageProps<"/assets/[id]">) {
  const user = await requireUser();
  const { id } = await params;
  const tab = String((await searchParams).tab ?? "details");
  const scope = assetWhereFor(user, "view");
  if (!scope) notFound();
  const include = {
    product: { include: { productType: true } },
    state: true,
    site: { select: { name: true } },
    department: { select: { name: true } },
    user: { select: { name: true, email: true } },
    parent: { select: { id: true, name: true, tag: true } },
    vendor: { select: { name: true } },
    acknowledgements: { orderBy: { requestedAt: "desc" as const }, take: 1, include: { user: { select: { name: true } } } },
  };
  let asset = await db.asset.findFirst({ where: { AND: [scope, { id }] }, include });
  const deleteScope = assetWhereFor(user, "delete");
  if (!asset && deleteScope) asset = await db.asset.findFirst({ where: { ...deleteScope, isDeleted: true, id }, include });
  if (!asset) notFound();
  await trackView(user.id, "Asset", asset.id);

  const editScope = assetWhereFor(user, "edit");
  const [editable, settings] = await Promise.all([editScope ? db.asset.count({ where: { AND: [editScope, { id }] } }) : 0, getSetting("assets")]);
  const canEdit = editable > 0 && !asset.isDeleted;
  const ack = asset.acknowledgements[0];
  const value = bookValue(
    { purchaseCost: decimal(asset.purchaseCost), purchaseDate: asset.purchaseDate, usefulLifeMonths: asset.usefulLifeMonths, salvageValue: decimal(asset.salvageValue), depreciationMethod: asset.depreciationMethod },
    new Date(),
  );
  const openLoan = await db.assetLoan.findFirst({ where: { assetId: id, returnedAt: null }, include: { user: { select: { name: true } } } });

  return (
    <div className="space-y-4">
      <Link href="/assets" className="text-sm text-indigo-700 hover:underline">
        ← Assets
      </Link>
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <div className="flex flex-wrap items-center gap-2 text-sm text-slate-500">
            <span className="font-medium">{asset.tag}</span>
            <Badge color={asset.state.color}>{asset.state.name}</Badge>
            <Badge>{asset.product.productType.name}</Badge>
            {openLoan ? <Badge color={openLoan.dueAt < new Date() ? "#dc2626" : "#d97706"}>On loan until {day(openLoan.dueAt)}</Badge> : null}
            {asset.isDeleted ? <Badge color="#dc2626">In trash</Badge> : null}
          </div>
          <h1 className="mt-1 text-xl font-semibold text-slate-900">{asset.name}</h1>
          <p className="text-sm text-slate-500">
            {asset.product.name}
            {asset.user ? ` · assigned to ${asset.user.name}` : " · not assigned"}
            {ack ? ` · ${ack.status === "PENDING" ? "waiting for confirmation" : ack.status === "ACCEPTED" ? "receipt confirmed" : "user says not received"}` : ""}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          {asset.isDeleted ? (
            <ConfirmButton action={restoreAssetAction.bind(null, id)} label="Restore" />
          ) : (
            <>
              {canEdit ? (
                <ButtonLink href={`/assets/${id}/edit`} variant="secondary">
                  Edit
                </ButtonLink>
              ) : null}
              <ButtonLink href={`/print/asset-labels?ids=${id}`} variant="secondary" target="_blank">
                Print label
              </ButtonLink>
              {canEdit && asset.userId && !openLoan ? <ConfirmButton action={returnAction.bind(null, id)} label="Return to store" variant="secondary" /> : null}
              {deleteScope ? <ConfirmButton action={trashAssetAction.bind(null, id)} label="Move to trash" variant="ghost" confirm="Move this asset to the trash?" /> : null}
            </>
          )}
        </div>
      </div>
      {ack?.status === "REJECTED" ? (
        <p role="alert" className="rounded-md bg-red-50 px-3 py-2 text-sm text-red-800">
          {ack.user.name} says they did not receive it{ack.comment ? `: ${ack.comment}` : "."}
        </p>
      ) : null}

      <RecordFieldValues module="ASSET" values={asset.customFields} />
      <nav className="flex flex-wrap gap-1 border-b border-slate-200 text-sm" aria-label="Asset sections">
        {TABS.map(([key, label]) => (
          <Link
            key={key}
            href={`/assets/${id}?tab=${key}`}
            className={`-mb-px border-b-2 px-3 py-2 ${tab === key ? "border-indigo-600 font-medium text-indigo-700" : "border-transparent text-slate-600 hover:text-slate-900"}`}
          >
            {label}
          </Link>
        ))}
      </nav>

      {tab === "components" ? (
        <ComponentsTab assetId={id} scopeUser={user} />
      ) : tab === "loans" ? (
        <LoansTab assetId={id} canEdit={canEdit} canLend={!asset.userId && asset.state.systemKey === "in_store"} loanDays={settings.loanDays} />
      ) : tab === "software" ? (
        <AssetSoftwareTab assetId={id} canEdit={canEdit} />
      ) : tab === "cmdb" ? (
        <AssetCmdbTab asset={asset} canEdit={canEdit} user={user} />
      ) : tab === "requests" ? (
        <AssetRequestsTab assetId={id} canEdit={canEdit} user={user} />
      ) : tab === "history" ? (
        <HistoryTab entity={{ type: "Asset", id }} labels={HISTORY_LABELS} />
      ) : (
        <div className="grid gap-4 lg:grid-cols-[1fr_22rem]">
          <div className="space-y-4">
            <Card className="p-5">
              <dl className="grid gap-3 sm:grid-cols-3">
                <Row label="Serial number">{asset.serialNumber}</Row>
                <Row label="Site">{asset.site?.name}</Row>
                <Row label="Location">{asset.location}</Row>
                <Row label="Department">{asset.department?.name}</Row>
                <Row label="Part of">
                  {asset.parent ? (
                    <Link href={`/assets/${asset.parent.id}`} className="text-indigo-700 hover:underline">
                      {asset.parent.tag} {asset.parent.name}
                    </Link>
                  ) : null}
                </Row>
                <Row label="Assigned since">{asset.assignedAt ? day(asset.assignedAt) : null}</Row>
                <Row label="Host name">{asset.hostname}</Row>
                <Row label="IP address">{asset.ipAddress}</Row>
                <Row label="MAC address">{asset.macAddress}</Row>
              </dl>
              {asset.notes ? <p className="mt-4 text-sm whitespace-pre-wrap text-slate-700">{asset.notes}</p> : null}
            </Card>
            {canEdit && !asset.userId ? (
              <Card className="p-4">
                <ActionForm action={assignAction.bind(null, id)} submitLabel="Assign" className="flex flex-wrap items-end gap-3">
                  <div className="w-80">
                    <span className="block text-sm font-medium text-slate-700">Assign to</span>
                    <UserPicker name="userId" label="Assign to" />
                    <FieldError name="userId" />
                  </div>
                </ActionForm>
              </Card>
            ) : null}
          </div>
          <Card className="p-5">
            <dl className="grid gap-3">
              <Row label="Vendor">{asset.vendor?.name}</Row>
              <Row label="Purchased">{day(asset.purchaseDate)}</Row>
              <Row label="Purchase cost">{money(decimal(asset.purchaseCost))}</Row>
              <Row label="Book value today">{value === null ? "Needs cost, purchase date and useful life" : `${money(value)} (${DEPRECIATION_LABEL[asset.depreciationMethod].toLowerCase()})`}</Row>
              <Row label="Warranty ends">
                {asset.warrantyExpiry ? (
                  <span className={asset.warrantyExpiry < new Date() ? "text-red-700" : ""}>
                    {day(asset.warrantyExpiry)}
                    {asset.warrantyExpiry < new Date() ? " (ended)" : ""}
                  </span>
                ) : null}
              </Row>
              <Row label="Added">{formatDateTime(asset.createdAt)}</Row>
            </dl>
          </Card>
        </div>
      )}
    </div>
  );
}

async function ComponentsTab({ assetId, scopeUser }: { assetId: string; scopeUser: Parameters<typeof assetWhereFor>[0] }) {
  const scope = assetWhereFor(scopeUser, "view");
  const parts = scope
    ? await db.asset.findMany({ where: { AND: [scope, { parentId: assetId }] }, include: { product: true, state: true }, orderBy: { tag: "asc" } })
    : [];
  return (
    <div className="space-y-2">
      <Table head={["Tag", "Name", "Product", "State"]} empty="No components. Set “Part of” on a component to attach it here.">
        {parts.map((p) => (
          <tr key={p.id}>
            <Td>{p.tag}</Td>
            <Td>
              <Link href={`/assets/${p.id}`} className="text-indigo-700 hover:underline">
                {p.name}
              </Link>
            </Td>
            <Td>{p.product.name}</Td>
            <Td>
              <Badge color={p.state.color}>{p.state.name}</Badge>
            </Td>
          </tr>
        ))}
      </Table>
    </div>
  );
}

async function LoansTab({ assetId, canEdit, canLend, loanDays }: { assetId: string; canEdit: boolean; canLend: boolean; loanDays: number }) {
  const loans = await db.assetLoan.findMany({ where: { assetId }, orderBy: { loanedAt: "desc" }, include: { user: { select: { name: true } } } });
  const due = daysAgo(-loanDays).toISOString().slice(0, 10);
  const now = new Date();
  return (
    <div className="space-y-4">
      <Table head={["Borrower", "Lent", "Due back", "Returned", "Notes", ""]} empty="Never lent.">
        {loans.map((l) => (
          <tr key={l.id}>
            <Td>{l.user.name}</Td>
            <Td>{day(l.loanedAt)}</Td>
            <Td className={!l.returnedAt && l.dueAt < now ? "text-red-700" : ""}>{day(l.dueAt)}</Td>
            <Td>{l.returnedAt ? day(l.returnedAt) : "—"}</Td>
            <Td className="whitespace-pre-wrap">{l.notes ?? ""}</Td>
            <Td className="text-right">{canEdit && !l.returnedAt ? <ConfirmButton action={returnLoanAction.bind(null, assetId, l.id)} label="Mark returned" variant="secondary" /> : null}</Td>
          </tr>
        ))}
      </Table>
      {canEdit && canLend ? (
        <Card className="p-4">
          <h3 className="mb-3 text-sm font-semibold">Lend this asset</h3>
          <ActionForm action={lendAction.bind(null, assetId)} submitLabel="Lend" className="grid gap-3 sm:grid-cols-3">
            <div>
              <span className="block text-sm font-medium text-slate-700">Borrower</span>
              <UserPicker name="borrowerId" label="Borrower" />
              <FieldError name="borrowerId" />
            </div>
            <Field label="Due back" name="dueAt">
              <Input name="dueAt" type="date" defaultValue={due} />
              <FieldError name="dueAt" />
            </Field>
            <Field label="Notes" name="notes">
              <Input name="notes" />
            </Field>
          </ActionForm>
        </Card>
      ) : canEdit ? (
        <p className="text-sm text-slate-500">Only unassigned assets in store can be lent.</p>
      ) : null}
    </div>
  );
}
