import { moneyFormatter } from "@/lib/money";
import { trackView } from "@/lib/recent";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ActionForm, ConfirmButton, FieldError } from "@/components/action-form";
import { Badge, Card, Field, Input, Select, Table, Td, Textarea } from "@/components/ui";
import {
  ActionGroup,
  ActionsMenu,
  BackButton,
  DetailRow,
  DetailSection,
  groupItem,
  groupPopover,
  MenuDisclosure,
  MenuItem,
  MetaChip,
  ModuleIcon,
  PrevNext,
  PropertiesPanel,
  PropRow,
  RecordScreen,
} from "@/components/screens";
import { UserPicker } from "@/components/user-picker";
import { HistoryTab } from "@/components/work-tabs";
import { assetWhereFor } from "@/lib/assets/scope";
import { decimal } from "@/lib/assets/service";
import { KIND_LABEL } from "@/lib/assets/tree";
import { bookValue, DEPRECIATION_LABEL } from "@/lib/assets/value";
import { can, requireUser } from "@/lib/auth/session";
import { CONTRACT_STATE_LABEL, contractState, contractWhereFor } from "@/lib/contracts/service";
import { db } from "@/lib/db";
import { purchaseWhereFor } from "@/lib/purchases/service";
import { getSetting } from "@/lib/settings";
import { formatDate, formatDateTime, viewerTimeZone } from "@/lib/time";
import { dayIn, daysAfter } from "@/lib/assets/loan-dates";
import { dayText } from "@/lib/history-values";
import { assignAction, emailAssetUserAction, extendLoanAction, lendAction, restoreAssetAction, returnAction, returnLoanAction, setLoanableAction, trashAssetAction } from "../actions";
import { assetAge } from "@/lib/assets/record-actions";
import { AssetCmdbTab, AssetRequestsTab, AssetSoftwareTab } from "./extra-tabs";
import { RecordFieldValues } from "@/components/record-field-inputs";
import { assetFieldDefs } from "@/lib/record-fields";

const TABS = [
  ["details", "Details"],
  ["components", "Components"],
  ["software", "Software"],
  ["cmdb", "Relationships"],
  ["contracts", "Contracts"],
  ["financials", "Financials"],
  ["loans", "Loans"],
  ["requests", "Requests"],
  ["history", "History"],
] as const;

const HISTORY_LABELS: Record<string, string> = {
  "asset.created": "Asset added",
  "asset.updated": "Updated",
  "asset.lent": "Lent",
  "asset.marked_loanable": "Marked as loanable",
  "asset.marked_not_loanable": "No longer loanable",
  "asset.user_emailed": "User emailed",
  "asset.copied": "Copied",
  "asset.loan_returned": "Loan returned",
  "asset.loan_extended": "Loan extended",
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

const ACK_TEXT = { PENDING: "waiting for confirmation", ACCEPTED: "receipt confirmed", REJECTED: "says not received" } as const;

// A moment's day in the viewer's zone (assigned, loaned, due back, returned), in the desk's date format.
const day = (d: Date | null) => (d ? formatDate(d) : "—");

export default async function AssetPage({ params, searchParams }: PageProps<"/assets/[id]">) {
  const money = await moneyFormatter();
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
    purchaseLine: { select: { order: { select: { id: true, number: true } } } },
  };
  let asset = await db.asset.findFirst({ where: { AND: [scope, { id }] }, include });
  const deleteScope = assetWhereFor(user, "delete");
  if (!asset && deleteScope) asset = await db.asset.findFirst({ where: { ...deleteScope, isDeleted: true, id }, include });
  if (!asset) notFound();
  await trackView(user.id, "Asset", asset.id);

  const editScope = assetWhereFor(user, "edit");
  const order = asset.purchaseLine?.order ?? null;
  const purchaseScope = order ? purchaseWhereFor(user, "view") : null;
  // Lists are newest first, so "Previous" is the next newer asset and "Next" the next older one.
  const seen = { AND: [scope, { isDeleted: false }] };
  const [editable, settings, operations, orderVisible, newer, older] = await Promise.all([
    editScope ? db.asset.count({ where: { AND: [editScope, { id }] } }) : 0,
    getSetting("assets"),
    getSetting("operations"),
    order && purchaseScope ? db.purchaseOrder.count({ where: { AND: [purchaseScope, { id: order.id }] } }).then(Boolean) : false,
    db.asset.findFirst({
      where: { AND: [seen, { OR: [{ createdAt: { gt: asset.createdAt } }, { createdAt: asset.createdAt, id: { gt: asset.id } }] }] },
      orderBy: [{ createdAt: "asc" }, { id: "asc" }],
      select: { id: true },
    }),
    db.asset.findFirst({
      where: { AND: [seen, { OR: [{ createdAt: { lt: asset.createdAt } }, { createdAt: asset.createdAt, id: { lt: asset.id } }] }] },
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      select: { id: true },
    }),
  ]);
  const canEdit = editable > 0 && !asset.isDeleted;
  const ack = asset.acknowledgements[0];
  const value = bookValue(
    { purchaseCost: decimal(asset.purchaseCost), purchaseDate: asset.purchaseDate, usefulLifeMonths: asset.usefulLifeMonths, salvageValue: decimal(asset.salvageValue), depreciationMethod: asset.depreciationMethod },
    new Date(),
  );
  const openLoan = await db.assetLoan.findFirst({ where: { assetId: id, returnedAt: null }, include: { user: { select: { name: true } } } });
  const type = asset.product.productType;
  const kindHref = `/assets?kind=${type.kind}`;
  const typeHref = `/assets?kind=${type.kind}&type=${type.id}`;

  const menuItems = asset.isDeleted ? (
    <ConfirmButton action={restoreAssetAction.bind(null, id)} label="Restore" variant="menu" />
  ) : (
    <>
      {canEdit && asset.userId && !openLoan ? <ConfirmButton action={returnAction.bind(null, id)} label="Return to store" variant="menu" /> : null}
      {canEdit ? <ConfirmButton action={setLoanableAction.bind(null, id, !asset.isLoanable)} label={asset.isLoanable ? "Mark as not loanable" : "Mark as loanable"} variant="menu" /> : null}
      {can(user, "requests", "create") ? <MenuItem href={`/requests/new?asset=${id}`}>New request</MenuItem> : null}
      {can(user, "assets", "create") ? <MenuItem href={`/assets/${id}/copy`}>Copy asset</MenuItem> : null}
      {canEdit && asset.userId && asset.user ? (
        <MenuDisclosure item="email-user" label="Email the user">
          <ActionForm action={emailAssetUserAction.bind(null, id)} submitLabel="Send email" className="space-y-3">
            <Field label="Subject" name="subject">
              <Input name="subject" defaultValue={`About ${asset.name} (${asset.tag})`} />
              <FieldError name="subject" />
            </Field>
            <Field label="Message" name="message">
              <Textarea name="message" rows={4} />
              <FieldError name="message" />
            </Field>
          </ActionForm>
        </MenuDisclosure>
      ) : null}
      {deleteScope ? <ConfirmButton action={trashAssetAction.bind(null, id)} label="Move to trash" variant="menu" confirm="Move this asset to the trash?" /> : null}
    </>
  );
  // Only an asset with something in its menu shows the menu.
  const hasMenu = asset.isDeleted || canEdit || can(user, "requests", "create") || can(user, "assets", "create") || Boolean(deleteScope);

  return (
    <RecordScreen
      actions={
        <>
          <BackButton href="/assets" label="assets" />
          {asset.isDeleted ? null : (
            <ActionGroup>
              {canEdit ? (
                <Link href={`/assets/${id}/edit`} className={groupItem}>
                  Edit
                </Link>
              ) : null}
              {canEdit && !asset.userId ? (
                <details className="relative">
                  <summary className={groupItem}>Assign</summary>
                  <div className={groupPopover}>
                    <ActionForm action={assignAction.bind(null, id)} submitLabel="Assign" className="space-y-3">
                      <div>
                        <span className="block text-[0.8667rem] font-medium text-sd-muted">Assign to</span>
                        <UserPicker name="userId" label="Assign to" />
                        <FieldError name="userId" />
                      </div>
                    </ActionForm>
                  </div>
                </details>
              ) : null}
              <Link href={`/print/asset-labels?ids=${id}`} target="_blank" className={groupItem}>
                Print label
              </Link>
            </ActionGroup>
          )}
        </>
      }
      menu={hasMenu ? <ActionsMenu>{menuItems}</ActionsMenu> : null}
      prevNext={<PrevNext prevHref={newer ? `/assets/${newer.id}` : null} nextHref={older ? `/assets/${older.id}` : null} noun="asset" />}
      icon={<ModuleIcon module="asset" size="lg" />}
      reference={asset.tag}
      title={asset.name}
      badges={
        <>
          {asset.ipAddress ? <MetaChip>{asset.ipAddress}</MetaChip> : null}
          {openLoan ? <Badge color={openLoan.dueAt < new Date() ? "#dc2626" : "#d97706"}>On loan until {day(openLoan.dueAt)}</Badge> : null}
          {asset.isLoanable ? <Badge color="#0d9488">Loanable</Badge> : null}
          {asset.isDeleted ? <Badge color="#dc2626">In trash</Badge> : null}
        </>
      }
      meta={
        <nav aria-label="Breadcrumb" className="text-sd-label">
          <Link href="/assets" className="hover:text-indigo-700 hover:underline">
            All assets
          </Link>
          <span aria-hidden> / </span>
          <Link href={kindHref} className="hover:text-indigo-700 hover:underline">
            {KIND_LABEL[type.kind]}
          </Link>
          <span aria-hidden> / </span>
          <Link href={typeHref} className="hover:text-indigo-700 hover:underline">
            {type.name}
          </Link>
        </nav>
      }
      tabs={TABS.map(([key, label]) => ({ key, label, href: `/assets/${id}?tab=${key}` }))}
      current={tab}
      aside={
        <PropertiesPanel>
          <PropRow label="Product">
            <Link href={typeHref} className="hover:text-indigo-700 hover:underline">
              {asset.product.name}
            </Link>
          </PropRow>
          <PropRow label="State">
            <Badge color={asset.state.color} shape="square">
              {asset.state.name}
            </Badge>
          </PropRow>
          <PropRow label="Assigned to">
            {asset.user ? (
              <>
                <div>{asset.user.name}</div>
                {ack ? <div className="text-[0.8rem] font-normal text-sd-muted">{ACK_TEXT[ack.status]}</div> : null}
              </>
            ) : null}
          </PropRow>
          <PropRow label="Site">{asset.site?.name}</PropRow>
          <PropRow label="Purchase order">
            {order && orderVisible ? (
              <Link href={`/purchases/${order.id}`} className="text-indigo-700 hover:underline">
                {operations.purchasePrefix}
                {order.number}
              </Link>
            ) : null}
          </PropRow>
          <PropRow label="Vendor">{asset.vendor?.name}</PropRow>
          <PropRow label="Age">{assetAge(asset.purchaseDate ?? asset.createdAt)}</PropRow>
          <PropRow label="Warranty ends">
            {asset.warrantyExpiry ? (
              <span className={asset.warrantyExpiry < new Date() ? "text-red-700" : ""}>
                {/* Phase 332: a day typed on the form, not a moment: shown as that day in every zone. */}
                {dayText(asset.warrantyExpiry)}
                {asset.warrantyExpiry < new Date() ? " (ended)" : ""}
              </span>
            ) : null}
          </PropRow>
        </PropertiesPanel>
      }
    >
      {ack?.status === "REJECTED" ? (
        <p role="alert" className="rounded-md bg-red-50 px-3 py-2 text-sm text-red-800">
          {ack.user.name} says they did not receive it{ack.comment ? `: ${ack.comment}` : "."}
        </p>
      ) : null}

      <RecordFieldValues module="ASSET" values={asset.customFields} defs={await assetFieldDefs(asset.product.productTypeId)} />

      {tab === "components" ? (
        <ComponentsTab assetId={id} scopeUser={user} />
      ) : tab === "loans" ? (
        <LoansTab assetId={id} canEdit={canEdit} canLend={!asset.userId && asset.state.systemKey === "in_store"} loanDays={settings.loanDays} />
      ) : tab === "software" ? (
        <AssetSoftwareTab assetId={id} canEdit={canEdit} />
      ) : tab === "cmdb" ? (
        <AssetCmdbTab asset={asset} canEdit={canEdit} user={user} />
      ) : tab === "contracts" ? (
        <ContractsTab assetId={id} scopeUser={user} prefix={operations.contractPrefix} />
      ) : tab === "financials" ? (
        <DetailSection title="Financials">
          <DetailRow label="Purchased">{asset.purchaseDate ? dayText(asset.purchaseDate) : null}</DetailRow>
          <DetailRow label="Purchase cost">{money(decimal(asset.purchaseCost))}</DetailRow>
          <DetailRow label="Book value today">{value === null ? "Needs cost, purchase date and useful life" : `${money(value)} (${DEPRECIATION_LABEL[asset.depreciationMethod].toLowerCase()})`}</DetailRow>
          <DetailRow label="Added">{formatDateTime(asset.createdAt)}</DetailRow>
        </DetailSection>
      ) : tab === "requests" ? (
        <AssetRequestsTab assetId={id} canEdit={canEdit} user={user} />
      ) : tab === "history" ? (
        <HistoryTab entity={{ type: "Asset", id }} labels={HISTORY_LABELS} />
      ) : (
        <>
          <DetailSection title="Details">
            <DetailRow label="Name">{asset.name}</DetailRow>
            <DetailRow label="Product">{asset.product.name}</DetailRow>
            <DetailRow label="Serial number">{asset.serialNumber}</DetailRow>
            <DetailRow label="Host name">{asset.hostname}</DetailRow>
          </DetailSection>
          <DetailSection title="Network">
            <DetailRow label="IP address">{asset.ipAddress}</DetailRow>
            <DetailRow label="MAC address">{asset.macAddress}</DetailRow>
          </DetailSection>
          <DetailSection title="Location and use">
            <DetailRow label="Site">{asset.site?.name}</DetailRow>
            <DetailRow label="Location">{asset.location}</DetailRow>
            <DetailRow label="Department">{asset.department?.name}</DetailRow>
            <DetailRow label="Part of">
              {asset.parent ? (
                <Link href={`/assets/${asset.parent.id}`} className="text-indigo-700 hover:underline">
                  {asset.parent.tag} {asset.parent.name}
                </Link>
              ) : null}
            </DetailRow>
            <DetailRow label="Assigned since">{asset.assignedAt ? day(asset.assignedAt) : null}</DetailRow>
          </DetailSection>
          {asset.notes ? (
            <DetailSection title="Notes">
              <p className="text-[0.8667rem] whitespace-pre-wrap text-sd-text sm:col-span-2">{asset.notes}</p>
            </DetailSection>
          ) : null}
        </>
      )}
    </RecordScreen>
  );
}

/** The contracts that cover this asset, as far as the person may see contracts. */
async function ContractsTab({ assetId, scopeUser, prefix }: { assetId: string; scopeUser: Parameters<typeof contractWhereFor>[0]; prefix: string }) {
  const scope = contractWhereFor(scopeUser, "view");
  const links = scope
    ? await db.contractAsset.findMany({
        where: { assetId, contract: scope },
        include: { contract: { select: { id: true, number: true, name: true, startDate: true, endDate: true, notifyDaysBefore: true, isDraft: true, canceledAt: true, vendor: { select: { name: true } } } } },
        orderBy: { createdAt: "asc" },
      })
    : [];
  const now = new Date();
  return (
    <Table head={["Contract", "Vendor", "Ends", "State"]} empty="No contracts cover this asset.">
      {links.map(({ contract: c }) => {
        const state = CONTRACT_STATE_LABEL[contractState(c, now)];
        return (
          <tr key={c.id}>
            <Td>
              <Link href={`/contracts/${c.id}`} className="text-indigo-700 hover:underline">
                {prefix}
                {c.number}
              </Link>{" "}
              {c.name}
            </Td>
            <Td>{c.vendor?.name ?? "—"}</Td>
            <Td className="whitespace-nowrap">{c.endDate ? dayText(c.endDate) : "No end date"}</Td>
            <Td>
              <Badge color={state.color}>{state.label}</Badge>
            </Td>
          </tr>
        );
      })}
    </Table>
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
  const [loans, departments] = await Promise.all([
    db.assetLoan.findMany({ where: { assetId }, orderBy: { loanedAt: "desc" }, include: { user: { select: { name: true } }, department: { select: { name: true } } } }),
    canEdit && canLend ? db.department.findMany({ orderBy: { name: "asc" }, select: { id: true, name: true } }) : [],
  ]);
  // Phase 335: the date boxes show and are read in the viewer's zone (actions.ts reads them so).
  const zone = viewerTimeZone();
  const now = new Date();
  const due = daysAfter(dayIn(now, zone), loanDays);
  return (
    <div className="space-y-4">
      <Table head={["Borrower", "Lent", "Due back", "Returned", "Notes", ""]} empty="Never lent.">
        {loans.map((l) => (
          <tr key={l.id}>
            <Td>{l.user?.name ?? `${l.department?.name} (department)`}</Td>
            <Td>{day(l.loanedAt)}</Td>
            <Td className={!l.returnedAt && l.dueAt < now ? "text-red-700" : ""}>{day(l.dueAt)}</Td>
            <Td>{l.returnedAt ? day(l.returnedAt) : "—"}</Td>
            <Td className="whitespace-pre-wrap">{l.notes ?? ""}</Td>
            <Td className="text-right">
              {canEdit && !l.returnedAt ? (
                <div className="flex flex-wrap items-end justify-end gap-2">
                  <ActionForm action={extendLoanAction.bind(null, assetId, l.id)} submitLabel="Extend loan" className="flex flex-wrap items-end gap-2">
                    <label className="sr-only" htmlFor={`extend-${l.id}`}>
                      New due date
                    </label>
                    <Input id={`extend-${l.id}`} name="dueAt" type="date" min={daysAfter(dayIn(l.dueAt, zone), 1)} defaultValue={daysAfter(dayIn(l.dueAt, zone), loanDays)} />
                    <FieldError name="dueAt" />
                  </ActionForm>
                  <ConfirmButton action={returnLoanAction.bind(null, assetId, l.id)} label="Mark returned" variant="secondary" />
                </div>
              ) : null}
            </Td>
          </tr>
        ))}
      </Table>
      {canEdit && canLend ? (
        <Card className="p-4">
          <h3 className="mb-3 text-sm font-semibold">Lend this asset</h3>
          <ActionForm action={lendAction.bind(null, assetId)} submitLabel="Lend" className="grid gap-3 sm:grid-cols-4">
            <div>
              <span className="block text-sm font-medium text-slate-700">Borrower</span>
              <UserPicker name="borrowerId" label="Borrower" />
              <FieldError name="borrowerId" />
            </div>
            <Field label="Or a department" name="departmentId">
              <Select name="departmentId" options={departments.map((d) => ({ value: d.id, label: d.name }))} placeholder="None" />
              <FieldError name="departmentId" />
            </Field>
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
