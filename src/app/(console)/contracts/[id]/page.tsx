import { dayText } from "@/lib/history-values";
import { moneyFormatter } from "@/lib/money";
import { RecordFieldValues } from "@/components/record-field-inputs";
import Link from "next/link";
import type { ReactNode } from "react";
import { notFound } from "next/navigation";
import { ActionForm, ConfirmButton, FieldError } from "@/components/action-form";
import { Badge, Card, Field, Input, Select, Table, Td, Textarea } from "@/components/ui";
import { ActionGroup, ActionsMenu, BackButton, groupItem, MenuDisclosure, MenuItem, ModuleIcon, PropertiesPanel, PropRow, PropSection, RecordScreen, RecordTabs } from "@/components/screens";
import { HistoryTab } from "@/components/work-tabs";
import { assetWhereFor } from "@/lib/assets/scope";
import { can, requireUser } from "@/lib/auth/session";
import { CONTRACT_STATE_LABEL, contractState, contractWhereFor, daysToExpire } from "@/lib/contracts/service";
import { renewalChain } from "@/lib/contracts/relations";
import { db } from "@/lib/db";
import { trackView } from "@/lib/recent";
import { getSetting } from "@/lib/settings";
import { composeDraft, contractConversations, type ComposeKind } from "@/lib/contracts/mails";
import { formatDateTime } from "@/lib/time";
import {
  addChildAction,
  addContractNoteAction,
  cancelContractAction,
  contractAssetAction,
  contractPurchaseAction,
  markActiveAction,
  removeChildAction,
  renewAction,
  sendContractEmailAction,
  setParentAction,
  trashContractAction,
} from "../actions";
import { requestWhereFor } from "@/lib/requests/scope";
import { formatRef } from "@/lib/requests/ref";
import { purchaseWhereFor, PURCHASE_STATUS_LABEL } from "@/lib/purchases/service";

const day = dayText;
const HISTORY = {
  "contract.created": "Contract added",
  "contract.updated": "Updated",
  "contract.renewed": "Renewed",
  "contract.deleted": "Deleted",
  "contract.asset_linked": "Asset linked",
  "contract.asset_unlinked": "Asset unlinked",
  "contract.request_linked": "Request linked",
  "contract.request_unlinked": "Request unlinked",
  "contract.canceled": "Canceled",
  "contract.note_added": "Note added",
  "contract.emailed_owner": "Emailed the owner",
  "contract.emailed_vendor": "Emailed the vendor",
  "contract.parent_set": "Parent contract set",
  "contract.parent_removed": "Parent contract removed",
  "contract.child_added": "Child contract added",
  "contract.child_removed": "Child contract removed",
  "contract.po_linked": "Purchase order associated",
  "contract.po_unlinked": "Purchase order dissociated",
};
// The reference's contract tabs, in its order.
const TABS = [
  ["details", "Details"],
  ["associations", "Associations"],
  ["renewals", "Renewals"],
  ["relationship", "Contract Relationship"],
  ["conversations", "Conversations"],
  ["usage", "Contract Usage"],
  ["history", "History"],
] as const;
const SUBTABS = [
  ["assets", "Assets"],
  ["licenses", "Software Licenses"],
  ["purchases", "Purchase Orders"],
] as const;

export default async function ContractPage({ params, searchParams }: PageProps<"/contracts/[id]">) {
  const money = await moneyFormatter();
  const user = await requireUser();
  const { id } = await params;
  const sp = await searchParams;
  const tab = TABS.some(([k]) => k === sp.tab) ? String(sp.tab) : "details";
  const sub = SUBTABS.some(([k]) => k === sp.sub) ? String(sp.sub) : "assets";
  const scope = contractWhereFor(user, "view");
  const c = scope
    ? await db.contract.findFirst({
        where: { AND: [scope, { id }] },
        include: {
          vendor: { select: { name: true, email: true, contactName: true, phone: true, website: true } },
          contractType: { select: { name: true } },
          owner: { select: { name: true, isActive: true } },
          renewedFrom: { select: { id: true, number: true } },
          renewedBy: { select: { id: true, number: true } },
          parent: { select: { id: true, number: true, name: true } },
          children: { where: { isDeleted: false }, select: { id: true, number: true, name: true, startDate: true, endDate: true, notifyDaysBefore: true, isDraft: true, canceledAt: true }, orderBy: { number: "asc" } },
          sites: { include: { site: { select: { name: true } } } },
          licenses: { include: { software: { select: { name: true } } }, orderBy: { name: "asc" } },
        },
      })
    : null;
  if (!c) notFound();
  // Phase 405: in the header's Recent menu, once the view scope has let the person in.
  await trackView(user.id, "Contract", c.id);
  const editScope = contractWhereFor(user, "edit");
  const deleteScope = contractWhereFor(user, "delete");
  const assetScope = assetWhereFor(user, "view");
  const requestScope = requestWhereFor(user, "view");
  const poScope = purchaseWhereFor(user, "view");
  const [canEdit, canDelete, settings, assets, notifyUsers, requests, requestSettings, purchases] = await Promise.all([
    editScope ? db.contract.count({ where: { AND: [editScope, { id }] } }).then(Boolean) : false,
    deleteScope ? db.contract.count({ where: { AND: [deleteScope, { id }] } }).then(Boolean) : false,
    getSetting("operations"),
    assetScope ? db.contractAsset.findMany({ where: { contractId: id, asset: assetScope }, include: { asset: { include: { state: true } } } }) : [],
    db.user.findMany({ where: { id: { in: c.notifyUserIds } }, select: { name: true } }),
    // Requests that invoked this contract, as far as this person may see them.
    requestScope
      ? db.requestContract.findMany({
          where: { contractId: id, request: requestScope },
          include: { request: { select: { number: true, kind: true, subject: true, status: { select: { name: true } } } } },
          orderBy: { createdAt: "desc" },
        })
      : [],
    getSetting("requests"),
    poScope ? db.contractPurchaseOrder.findMany({ where: { contractId: id, purchaseOrder: poScope }, include: { purchaseOrder: { select: { id: true, number: true, title: true, status: true } } }, orderBy: { createdAt: "asc" } }) : [],
  ]);
  const state = contractState(c);
  const ref = (n: number) => `${settings.contractPrefix}${n}`;
  const base = `/contracts/${id}`;
  const canceled = Boolean(c.canceledAt);
  const canEmail = { owner: canEdit && Boolean(c.owner?.isActive), vendor: canEdit && Boolean(c.vendor?.email) };
  const composing = (sp.compose === "owner" || sp.compose === "vendor") && canEmail[sp.compose] ? (sp.compose as ComposeKind) : null;
  const daysLeft = daysToExpire(c.endDate);
  // Other contracts that may become this one's parent or child (the server checks loops).
  const others =
    canEdit && tab === "relationship" && editScope
      ? await db.contract.findMany({ where: { AND: [contractWhereFor(user, "view")!, { id: { not: id } }] }, orderBy: { number: "asc" }, select: { id: true, number: true, name: true, parentId: true }, take: 500 })
      : [];

  return (
    <RecordScreen
      actions={
        <>
          <BackButton href="/contracts" label="contracts" />
          {canEdit ? (
            <ActionGroup>
              <Link href={`/contracts/${id}/edit`} className={groupItem}>
                Edit
              </Link>
              {c.isDraft ? <ConfirmButton action={markActiveAction.bind(null, id)} label="Mark as Active" variant="group" /> : null}
            </ActionGroup>
          ) : null}
        </>
      }
      menu={
        canDelete || canEdit ? (
          <ActionsMenu>
            {canEdit && !canceled && !c.isDraft ? (
              <MenuDisclosure item="cancel" label="Cancel Contract">
                <ActionForm action={cancelContractAction.bind(null, id)} submitLabel="Cancel contract" className="space-y-2">
                  <Field label="Reason" name="reason" id="cancel-reason">
                    <Textarea name="reason" id="cancel-reason" rows={3} />
                    <FieldError name="reason" />
                  </Field>
                  <p className="text-xs text-slate-500">No more reminders, requests or renewals. The owner and the people to notify hear.</p>
                </ActionForm>
              </MenuDisclosure>
            ) : null}
            {canEdit ? <MenuItem href={`${base}?tab=relationship`}>Select Parent Contract</MenuItem> : null}
            {canEdit ? <MenuItem href={`${base}?tab=relationship#add-child`}>Associate Child Contract</MenuItem> : null}
            {canEdit ? <MenuItem href={`${base}?tab=conversations#add-note`}>Add Note</MenuItem> : null}
            {canEmail.owner ? <MenuItem href={`${base}?tab=conversations&compose=owner`}>Email the Owner</MenuItem> : null}
            {canEmail.vendor ? <MenuItem href={`${base}?tab=conversations&compose=vendor`}>Email the Vendor</MenuItem> : null}
            {canDelete ? <ConfirmButton action={trashContractAction.bind(null, id)} label="Delete" variant="menu" confirm="Delete this contract?" /> : null}
          </ActionsMenu>
        ) : null
      }
      icon={<ModuleIcon module="contract" size="lg" />}
      reference={ref(c.number)}
      title={c.name}
      titleRight={
        c.isDraft ? (
          <Badge color="#ec835a" shape="square">
            DRAFT
          </Badge>
        ) : null
      }
      tabs={TABS.map(([key, label]) => ({ key, label, href: `${base}?tab=${key}` }))}
      current={tab}
      aside={
        <PropertiesPanel
          sections={
            <>
              {c.vendor ? (
                <PropSection title="Vendor details">
                  <PropRow label="Vendor name">{c.vendor.name}</PropRow>
                  <PropRow label="Contact person">{c.vendor.contactName}</PropRow>
                  <PropRow label="Email">{c.vendor.email}</PropRow>
                  <PropRow label="Phone">{c.vendor.phone}</PropRow>
                  <PropRow label="Web URL">{c.vendor.website}</PropRow>
                </PropSection>
              ) : null}
              <PropSection title="Associations">
                <PropRow label="Assets">
                  <Link href={`${base}?tab=associations&sub=assets`} className="text-indigo-700 hover:underline">
                    {assets.length}
                  </Link>
                </PropRow>
                <PropRow label="Software licenses">
                  <Link href={`${base}?tab=associations&sub=licenses`} className="text-indigo-700 hover:underline">
                    {c.licenses.length}
                  </Link>
                </PropRow>
                <PropRow label="Purchase orders">
                  <Link href={`${base}?tab=associations&sub=purchases`} className="text-indigo-700 hover:underline">
                    {purchases.length}
                  </Link>
                </PropRow>
              </PropSection>
            </>
          }
        >
          <PropRow label="Contract ID">{ref(c.number)}</PropRow>
          <PropRow label="State">
            <Badge color={CONTRACT_STATE_LABEL[state].color} shape="square">
              {CONTRACT_STATE_LABEL[state].label}
            </Badge>
          </PropRow>
          {c.canceledAt ? <PropRow label="Canceled on">{day(c.canceledAt)}</PropRow> : null}
          <PropRow label="Type">{c.contractType?.name}</PropRow>
          <PropRow label="Vendor">{c.vendor?.name}</PropRow>
          {/* Start and end on one line, as "2026-01-01 to 2027-01-01". */}
          <PropRow label="Term">
            {day(c.startDate)} to {c.endDate ? day(c.endDate) : "no end date (indefinite)"}
          </PropRow>
          <PropRow label="Days to expire">{daysLeft === null ? "Never expires" : daysLeft < 0 ? "Expired" : `${daysLeft}`}</PropRow>
          <PropRow label="Value">{c.value !== null ? money(c.value) : null}</PropRow>
          <PropRow label="Owner">{c.owner?.name}</PropRow>
          <PropRow label="Notify">
            <div>{c.notifyDaysBefore} days before the end</div>
            <div className="text-[0.8rem] font-normal text-sd-muted">to {[c.owner?.name, ...notifyUsers.map((u) => u.name), ...c.emailsToNotify].filter(Boolean).join(", ") || "nobody"}</div>
          </PropRow>
          {c.requestBeforeDays !== null ? <PropRow label="Raise a request">{c.requestBeforeDays} days before the end</PropRow> : null}
          <PropRow label="Auto renew">{c.autoRenew ? (c.prolongationMonths ? `Yes, by ${c.prolongationMonths} month${c.prolongationMonths === 1 ? "" : "s"}` : "Yes") : "No"}</PropRow>
          {c.renewedFrom ? (
            <PropRow label="Renewal of">
              <Link href={`/contracts/${c.renewedFrom.id}`} className="text-indigo-700 hover:underline">
                {ref(c.renewedFrom.number)}
              </Link>
            </PropRow>
          ) : null}
          {c.renewedBy ? (
            <PropRow label="Renewed as">
              <Link href={`/contracts/${c.renewedBy.id}`} className="text-indigo-700 hover:underline">
                {ref(c.renewedBy.number)}
              </Link>
            </PropRow>
          ) : null}
          {c.parent ? (
            <PropRow label="Part of">
              <Link href={`/contracts/${c.parent.id}`} className="text-indigo-700 hover:underline">
                {ref(c.parent.number)} {c.parent.name}
              </Link>
            </PropRow>
          ) : null}
          <PropRow label="Sites">{c.sites.length ? c.sites.map((s) => s.site.name).join(", ") : null}</PropRow>
        </PropertiesPanel>
      }
    >
      {tab === "conversations" ? (
        <Conversations id={id} canEdit={canEdit} composing={composing} />
      ) : tab === "history" ? (
        <HistoryTab entity={{ type: "Contract", id }} labels={HISTORY} />
      ) : tab === "associations" ? (
        <div className="space-y-4">
          <h2 className="font-semibold">Associations</h2>
          <RecordTabs label="Associations" tabs={SUBTABS.map(([key, label]) => ({ key, label, href: `${base}?tab=associations&sub=${key}` }))} current={sub} />
          {sub === "licenses" ? (
            <Table head={["Licence", "Software", "Seats", "Expires"]} empty="No software licenses under this contract.">
              {c.licenses.map((l) => (
                <tr key={l.id}>
                  <Td>
                    <Link href={`/assets/software/licenses/${l.id}`} className="text-indigo-700 hover:underline">
                      {l.name}
                    </Link>
                  </Td>
                  <Td>{l.software.name}</Td>
                  <Td>{l.seats ?? "Unlimited"}</Td>
                  <Td>{l.expiresAt ? day(l.expiresAt) : "—"}</Td>
                </tr>
              ))}
            </Table>
          ) : sub === "purchases" ? (
            <section className="space-y-3">
              <Table head={["Purchase order", "Title", "Status", ""]} empty="No purchase orders associated.">
                {purchases.map((p) => (
                  <tr key={p.purchaseOrderId}>
                    <Td className="whitespace-nowrap">
                      <Link href={`/purchases/${p.purchaseOrder.id}`} className="text-indigo-700 hover:underline">
                        {settings.purchasePrefix}
                        {p.purchaseOrder.number}
                      </Link>
                    </Td>
                    <Td>{p.purchaseOrder.title}</Td>
                    <Td>
                      <Badge color={PURCHASE_STATUS_LABEL[p.purchaseOrder.status].color}>{PURCHASE_STATUS_LABEL[p.purchaseOrder.status].label}</Badge>
                    </Td>
                    <Td className="text-right">
                      {canEdit ? (
                        <ActionForm action={contractPurchaseAction.bind(null, id, false)} submitLabel="Dissociate" className="inline">
                          <input type="hidden" name="purchaseOrderId" value={p.purchaseOrderId} />
                        </ActionForm>
                      ) : null}
                    </Td>
                  </tr>
                ))}
              </Table>
              {canEdit ? (
                <ActionForm action={contractPurchaseAction.bind(null, id, true)} submitLabel="Associate" className="flex flex-wrap items-end gap-3">
                  <Field label="Purchase order" name="purchaseOrder" id="contract-po">
                    <Input name="purchaseOrder" id="contract-po" placeholder={`${settings.purchasePrefix}12`} className="w-40" />
                    <FieldError name="purchaseOrder" />
                  </Field>
                </ActionForm>
              ) : null}
            </section>
          ) : (
            <section className="space-y-3">
              <Table head={["Tag", "Name", "State", ""]} empty="No assets linked.">
                {assets.map((a) => (
                  <tr key={a.assetId}>
                    <Td>{a.asset.tag}</Td>
                    <Td>
                      <Link href={`/assets/${a.assetId}`} className="text-indigo-700 hover:underline">
                        {a.asset.name}
                      </Link>
                    </Td>
                    <Td>
                      <Badge color={a.asset.state.color}>{a.asset.state.name}</Badge>
                    </Td>
                    <Td className="text-right">
                      {canEdit ? (
                        <ActionForm action={contractAssetAction.bind(null, id, false)} submitLabel="Dissociate" className="inline">
                          <input type="hidden" name="assetId" value={a.assetId} />
                        </ActionForm>
                      ) : null}
                    </Td>
                  </tr>
                ))}
              </Table>
              {canEdit ? (
                <ActionForm action={contractAssetAction.bind(null, id, true)} submitLabel="Associate" className="flex flex-wrap items-end gap-3">
                  <Field label="Asset tag" name="assetTag" id="contract-asset-tag">
                    <Input name="assetTag" id="contract-asset-tag" placeholder="AST-12" className="w-40" />
                    <FieldError name="assetTag" />
                  </Field>
                </ActionForm>
              ) : null}
            </section>
          )}
        </div>
      ) : tab === "renewals" ? (
        <Renewals id={id} prefix={settings.contractPrefix} money={money}>
          {canEdit && !canceled && !c.isDraft && !c.renewedBy && c.endDate && can(user, "contracts", "create") ? (
            <Card className="p-4">
              <h2 className="mb-2 text-sm font-semibold">Renew Contract</h2>
              <ActionForm action={renewAction.bind(null, id)} submitLabel="Renew" className="flex flex-wrap items-end gap-3">
                <Field label="New end date" name="endDate" id="renew-end">
                  <Input name="endDate" id="renew-end" type="date" />
                  <FieldError name="endDate" />
                </Field>
              </ActionForm>
              <p className="mt-1 text-xs text-slate-500">Creates a new contract starting the day after this one ends, with the same assets.</p>
            </Card>
          ) : null}
        </Renewals>
      ) : tab === "relationship" ? (
        <div className="max-w-3xl space-y-4">
          <section className="space-y-2">
            <h2 className="font-semibold">Parent contract</h2>
            {c.parent ? (
              <p className="text-sm">
                <Link href={`/contracts/${c.parent.id}`} className="text-indigo-700 hover:underline">
                  {ref(c.parent.number)}
                </Link>{" "}
                {c.parent.name}
              </p>
            ) : (
              <p className="text-sm text-slate-500">None.</p>
            )}
            {canEdit ? (
              <ActionForm action={setParentAction.bind(null, id)} submitLabel="Select Parent Contract" className="flex flex-wrap items-end gap-3">
                <Field label="Parent" name="parentId" id="contract-parent">
                  <Select id="contract-parent" name="parentId" options={others.map((o) => ({ value: o.id, label: `${ref(o.number)} ${o.name}` }))} placeholder="— None —" defaultValue={c.parent?.id ?? ""} />
                  <FieldError name="parentId" />
                </Field>
              </ActionForm>
            ) : null}
          </section>
          <section className="space-y-2" id="add-child">
            <h2 className="font-semibold">Child contracts</h2>
            <Table head={["Contract", "Ends", "State", ""]} empty="No child contracts.">
              {c.children.map((k) => {
                const st = contractState(k);
                return (
                  <tr key={k.id}>
                    <Td>
                      <Link href={`/contracts/${k.id}`} className="text-indigo-700 hover:underline">
                        {ref(k.number)}
                      </Link>{" "}
                      {k.name}
                    </Td>
                    <Td>{k.endDate ? day(k.endDate) : "No end date"}</Td>
                    <Td>
                      <Badge color={CONTRACT_STATE_LABEL[st].color}>{CONTRACT_STATE_LABEL[st].label}</Badge>
                    </Td>
                    <Td className="text-right">{canEdit ? <ConfirmButton action={removeChildAction.bind(null, id, k.id)} label="Remove" variant="ghost" confirm="Take this contract out of this one?" /> : null}</Td>
                  </tr>
                );
              })}
            </Table>
            {canEdit ? (
              <ActionForm action={addChildAction.bind(null, id)} submitLabel="Associate Child Contract" className="flex flex-wrap items-end gap-3">
                <Field label="Child contract" name="childId" id="contract-child">
                  <Select
                    id="contract-child"
                    name="childId"
                    options={others.filter((o) => o.parentId !== id).map((o) => ({ value: o.id, label: `${ref(o.number)} ${o.name}` }))}
                    placeholder="— Choose —"
                  />
                  <FieldError name="childId" />
                </Field>
              </ActionForm>
            ) : null}
          </section>
        </div>
      ) : tab === "usage" ? (
        <section className="space-y-2">
          <h2 className="font-semibold">Contract usage</h2>
          <Table head={["Date", "Request", "Description", "Status"]} empty="This contract is not invoked.">
            {requests.map((l) => (
              <tr key={l.requestId}>
                <Td className="whitespace-nowrap">{formatDateTime(l.createdAt)}</Td>
                <Td className="whitespace-nowrap">
                  <Link href={`/requests/${l.request.number}`} className="text-indigo-700 hover:underline">
                    {formatRef(l.request, requestSettings)}
                  </Link>
                </Td>
                <Td>{l.request.subject}</Td>
                <Td>{l.request.status.name}</Td>
              </tr>
            ))}
          </Table>
        </section>
      ) : (
        <div className="space-y-4">
          {c.canceledAt ? (
            <div className="max-w-3xl rounded border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-800">
              Canceled on {day(c.canceledAt)}. Reason: <span className="whitespace-pre-wrap">{c.cancelReason}</span>
            </div>
          ) : null}
          {c.description ? <p className="mt-2 max-w-3xl text-sm whitespace-pre-wrap text-slate-700">{c.description}</p> : null}
          {c.supportDetails ? (
            <div className="mt-2 max-w-3xl text-sm">
              <div className="text-xs font-medium text-slate-500">Support details</div>
              <p className="whitespace-pre-wrap text-slate-700">{c.supportDetails}</p>
            </div>
          ) : null}
          {!c.description && !c.supportDetails ? <p className="text-sm text-slate-500">No description.</p> : null}
          <RecordFieldValues module="CONTRACT" values={c.customFields} />
        </div>
      )}
    </RecordScreen>
  );
}

/** The Renewals tab: the chain of contracts this one belongs to, with Renew Contract. */
async function Renewals({ id, prefix, money, children }: { id: string; prefix: string; money: (n: number | string | { toString(): string }) => string; children: ReactNode }) {
  const chain = await renewalChain(id);
  const renewals = chain.filter((r) => r.renewedFromId);
  return (
    <section className="space-y-3">
      <h2 className="font-semibold">Renewals</h2>
      <Table head={["Contract ID", "Name", "Active from", "Active till", "Contract cost", "Renewed on", "Renewed by"]} empty="No renewal details available.">
        {renewals.map((r) => (
          <tr key={r.id} className={r.id === id ? "bg-indigo-50/40" : undefined}>
            <Td className="whitespace-nowrap">
              <Link href={`/contracts/${r.id}`} className="text-indigo-700 hover:underline">
                {prefix}
                {r.number}
              </Link>
            </Td>
            <Td>{r.name}</Td>
            <Td>{day(r.startDate)}</Td>
            <Td>{r.endDate ? day(r.endDate) : "Indefinite"}</Td>
            <Td>{r.value !== null ? money(r.value as never) : "—"}</Td>
            <Td>{formatDateTime(r.createdAt)}</Td>
            <Td>{r.renewedBy}</Td>
          </tr>
        ))}
      </Table>
      {children}
    </section>
  );
}

/** Mails sent about the contract and its notes, with Add Note and the Email the Owner / Vendor form. */
async function Conversations({ id, canEdit, composing }: { id: string; canEdit: boolean; composing: ComposeKind | null }) {
  const [items, draft] = await Promise.all([contractConversations(id), composing ? composeDraft(id, composing) : null]);
  return (
    <div className="max-w-3xl space-y-4">
      {composing && draft?.to ? (
        <Card className="p-4">
          <h2 className="mb-2 text-sm font-semibold">{composing === "owner" ? "Email the Owner" : "Email the Vendor"}</h2>
          <ActionForm action={sendContractEmailAction.bind(null, id, composing)} submitLabel="Send" className="space-y-3">
            <div className="text-sm">
              <span className="text-slate-500">To:</span> {draft.to.name} &lt;{draft.to.email}&gt;
            </div>
            <Field label="Subject" name="subject" id="compose-subject">
              <Input name="subject" id="compose-subject" defaultValue={draft.subject} />
              <FieldError name="subject" />
            </Field>
            <Field label="Message" name="body" id="compose-body">
              <Textarea name="body" id="compose-body" rows={8} defaultValue={draft.body} />
              <FieldError name="body" />
            </Field>
          </ActionForm>
        </Card>
      ) : null}
      {canEdit ? (
        <Card className="p-4" id="add-note">
          <h2 className="mb-2 text-sm font-semibold">Add Note</h2>
          <ActionForm action={addContractNoteAction.bind(null, id)} submitLabel="Add note" className="space-y-2">
            <Field label="Note" name="body" id="contract-note">
              <Textarea name="body" id="contract-note" rows={3} />
              <FieldError name="body" />
            </Field>
          </ActionForm>
        </Card>
      ) : null}
      {items.length ? (
        <ul className="space-y-3">
          {items.map((i) => (
            <li key={`${i.kind}-${i.id}`} data-conversation={i.kind} className="rounded border border-sd-border bg-white p-3">
              <div className="flex flex-wrap items-baseline gap-2 text-sm">
                <Badge shape="square" color={i.kind === "note" ? "#f59e0b" : "#4f46e5"}>
                  {i.kind === "note" ? "Note" : "Email"}
                </Badge>
                <span className="font-medium">{i.title}</span>
                <span className="text-xs text-slate-500">
                  {i.kind === "note" ? `by ${i.who}` : `to ${i.who}`} · {formatDateTime(i.at)}
                </span>
              </div>
              <p className="mt-2 text-sm whitespace-pre-wrap text-slate-700">{i.body}</p>
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-sm text-slate-500">No conversations yet.</p>
      )}
    </div>
  );
}
