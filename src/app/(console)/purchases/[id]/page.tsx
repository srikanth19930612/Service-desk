import { dayText } from "@/lib/history-values";
import { lineAmount, orderTotals, paymentState } from "@/lib/purchases/totals";
import { moneyFormatter } from "@/lib/money";
import { RecordFieldValues } from "@/components/record-field-inputs";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ActionForm, ConfirmButton, FieldError } from "@/components/action-form";
import { Badge, Card, Field, Input, Select, Table, Td, Textarea } from "@/components/ui";
import { ActionGroup, ActionsMenu, BackButton, groupItem, MenuItem, MetaField, MetaSep, ModuleIcon, PropertiesPanel, PropRow, PropSection, RecordScreen } from "@/components/screens";
import { HistoryTab } from "@/components/work-tabs";
import { can, requireUser } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { canDecideStep, PURCHASE_STATUS_LABEL, purchaseWhereFor } from "@/lib/purchases/service";
import { trackView } from "@/lib/recent";
import { trashDays } from "@/lib/retention";
import { getSetting } from "@/lib/settings";
import { formatDateTime } from "@/lib/time";
import { composeDraft, purchaseConversations, type ComposeKind } from "@/lib/purchases/mails";
import {
  addPurchaseNoteAction,
  cancelAction,
  closeAction,
  decideAction,
  deletePurchaseAction,
  duplicatePurchaseAction,
  invoiceAction,
  detachPurchaseRequestAction,
  orderedAction,
  paymentAction,
  purchaseRequestAction,
  receiveAction,
  remindApproversAction,
  removeBillingAction,
  sendPurchaseEmailAction,
  submitAction,
} from "../actions";
import { formatRef } from "@/lib/requests/ref";
import { toBase } from "@/lib/currencies";
import { formatMoney } from "@/lib/money";

const HISTORY = {
  "purchase.created": "Order raised",
  "purchase.updated": "Updated",
  "purchase.submitted": "Sent for approval",
  "purchase.approved": "Approved",
  "purchase.step_approved": "Approval step passed",
  "purchase.rejected": "Rejected",
  "purchase.ordered": "Ordered from the vendor",
  "purchase.received": "Goods received",
  "purchase.cancelled": "Cancelled",
  "purchase.request_linked": "Service request linked",
  "purchase.request_unlinked": "Service request detached",
  "purchase.invoiced": "Invoice recorded",
  "purchase.paid": "Payment recorded",
  "purchase.invoice_removed": "Invoice removed",
  "purchase.payment_removed": "Payment removed",
  "purchase.closed": "Closed",
  "purchase.approval_reminded": "Approvers reminded",
  "purchase.approval_moved": "Approval moved to someone else",
  "purchase.note_added": "Note added",
  "purchase.emailed_owner": "Emailed the owner",
  "purchase.emailed_vendor": "Emailed the vendor",
  // Phase 192: the trash (an order deleted for good keeps its "Deleted for good" row in Setup's audit log).
  "purchase.deleted": "Moved to the trash",
  "purchase.restored": "Restored from the trash",
};
const TABS = [
  ["details", "Details"],
  ["conversations", "Conversations"],
  ["history", "History"],
] as const;

export default async function PurchasePage({ params, searchParams }: PageProps<"/purchases/[id]">) {
  const user = await requireUser();
  const { id } = await params;
  const sp = await searchParams;
  const tab = String(sp.tab ?? "details");
  const scope = purchaseWhereFor(user, "view");
  const po = scope
    ? await db.purchaseOrder.findFirst({
        where: { AND: [scope, { id }] },
        include: {
          vendor: { select: { name: true, email: true } },
          requestedBy: { select: { name: true, isActive: true } },
          owner: { select: { name: true, isActive: true } },
          request: { select: { number: true, kind: true, subject: true } },
          contracts: { include: { contract: { select: { id: true, number: true, name: true, isDeleted: true } } } },
          approvedBy: { select: { name: true } },
          costCenter: { select: { name: true } },
          glCode: { select: { name: true } },
          site: { select: { name: true } },
          lines: { orderBy: { sortOrder: "asc" }, include: { product: { select: { name: true } }, service: { select: { name: true } }, assets: { select: { id: true, tag: true } } } },
          invoices: { orderBy: { invoiceDate: "asc" } },
          payments: { orderBy: { paidAt: "asc" }, include: { invoice: { select: { number: true } } } },
        },
      })
    : null;
  if (!po) notFound();
  // Phase 405: in the header's Recent menu, once the view scope has let the person in.
  await trackView(user.id, "PurchaseOrder", po.id);
  // Amounts in the order's own currency when it has one.
  const money = await moneyFormatter(po.currency);
  const totals = orderTotals(po.lines, po);
  const owed = paymentState(totals.total, po.invoices, po.payments);
  const [settings, requestSettings] = await Promise.all([getSetting("operations"), getSetting("requests")]);
  // An order in another currency also shows its total in the base one, at today's rate.
  const inBase = po.currency && po.currency !== settings.currency ? await toBase(totals.total, po.currency) : null;
  const editScope = purchaseWhereFor(user, "edit");
  const canEditOrder = editScope ? (await db.purchaseOrder.count({ where: { AND: [editScope, { id }] } })) > 0 : false;
  const mine = po.requestedById === user.id;
  const canChangeDraft = (mine && can(user, "purchases", "create")) || canEditOrder;
  const approveScope = purchaseWhereFor(user, "approve");
  const [inApproveScope, stepOk, chain] = await Promise.all([
    approveScope ? db.purchaseOrder.count({ where: { AND: [approveScope, { id }] } }).then(Boolean) : false,
    canDecideStep(id, user.id),
    db.purchaseApproval.findMany({ where: { orderId: id }, orderBy: { sortOrder: "asc" }, include: { decidedBy: { select: { name: true } } } }),
  ]);
  const canApprove = !mine && inApproveScope && stepOk;
  // Phase 192: Delete beside Edit, as the reference has it, for people whose delete scope reaches the order.
  const deleteScope = purchaseWhereFor(user, "delete");
  const canDelete = deleteScope ? (await db.purchaseOrder.count({ where: { AND: [deleteScope, { id }] } })) > 0 : false;
  const status = PURCHASE_STATUS_LABEL[po.status];
  const receivable = po.status === "ORDERED" || po.status === "PARTLY_RECEIVED";
  const canEditDraft = canChangeDraft && (po.status === "DRAFT" || po.status === "REJECTED");
  const canSend = mine && po.status === "DRAFT";
  const canOrder = canEditOrder && po.status === "APPROVED";
  const canClose = canEditOrder && (po.status === "RECEIVED" || po.status === "PARTLY_RECEIVED");
  const canDuplicate = can(user, "purchases", "create");
  const canCancel = canChangeDraft && !["RECEIVED", "PARTLY_RECEIVED", "CANCELLED"].includes(po.status);
  const base = `/purchases/${id}`;
  // Notes and reminders: whoever raised it or may edit it. Mails from the page: editors only.
  const canNote = canChangeDraft;
  const canRemind = canChangeDraft && po.status === "PENDING_APPROVAL";
  const canEmail = { owner: canEditOrder && Boolean((po.owner ?? po.requestedBy).isActive), vendor: canEditOrder && Boolean(po.vendor?.email) };
  const composing = (sp.compose === "owner" || sp.compose === "vendor") && canEmail[sp.compose] ? (sp.compose as ComposeKind) : null;
  const percent = (label: string, value: unknown) => `${label}${Number(value) ? ` (${Number(value)}%)` : ""}`;

  return (
    <RecordScreen
      actions={
        <>
          <BackButton href="/purchases" label="purchase orders" />
          {canEditDraft || canSend || canOrder || canClose || canDelete ? (
            <ActionGroup>
              {canEditDraft ? (
                <Link href={`/purchases/${id}/edit`} className={groupItem}>
                  Edit
                </Link>
              ) : null}
              {canSend ? <ConfirmButton action={submitAction.bind(null, id)} label="Send for approval" variant="group" /> : null}
              {canOrder ? <ConfirmButton action={orderedAction.bind(null, id)} label="Mark as ordered" variant="group" /> : null}
              {canClose ? <ConfirmButton action={closeAction.bind(null, id)} label="Close order" variant="group" confirm="Close this purchase order? Nothing more will be received on it." /> : null}
              {canDelete ? (
                <ConfirmButton
                  action={deletePurchaseAction.bind(null, id)}
                  label="Delete"
                  variant="group"
                  confirm={`Are you sure you want to delete this purchase order? It goes to the trash, from where it can be restored within ${await trashDays()} days.`}
                />
              ) : null}
            </ActionGroup>
          ) : null}
        </>
      }
      menu={
        canDuplicate || canCancel || canNote || canEmail.owner || canEmail.vendor ? (
          <ActionsMenu>
            {canRemind ? <ConfirmButton action={remindApproversAction.bind(null, id)} label="Send approval reminder" variant="menu" confirm="Remind the approvers of the step this order waits on?" /> : null}
            {canNote ? <MenuItem href={`${base}?tab=conversations#add-note`}>Add Note</MenuItem> : null}
            {canEmail.owner ? <MenuItem href={`${base}?tab=conversations&compose=owner`}>Email the PO Owner</MenuItem> : null}
            {canEmail.vendor ? <MenuItem href={`${base}?tab=conversations&compose=vendor`}>Email the PO Vendor</MenuItem> : null}
            {canDuplicate ? <ConfirmButton action={duplicatePurchaseAction.bind(null, id)} label="Duplicate" variant="menu" confirm="Create a new draft order with the same details and lines?" /> : null}
            {canCancel ? <ConfirmButton action={cancelAction.bind(null, id)} label="Cancel order" variant="menu" confirm="Cancel this purchase order?" /> : null}
          </ActionsMenu>
        ) : null
      }
      icon={<ModuleIcon module="purchase" size="lg" />}
      reference={`${settings.purchasePrefix}${po.number}`}
      title={po.title}
      tabs={TABS.map(([key, label]) => ({ key, label, href: `${base}?tab=${key}` }))}
      current={tab}
      meta={
        <>
          <span>
            Raised by {po.requestedBy.name} on {formatDateTime(po.createdAt)}
          </span>
          {po.currency ? (
            <>
              <MetaSep />
              <MetaField label="Currency">{po.currency}</MetaField>
            </>
          ) : null}
        </>
      }
      aside={
        <PropertiesPanel
          sections={
            <PropSection title="Totals">
              <PropRow label="Sub total">{money(totals.subTotal)}</PropRow>
              <PropRow label={percent("Discount", po.discountPercent)}>{money(totals.discount ? -totals.discount : 0)}</PropRow>
              <PropRow label="Total (net)">{money(totals.net)}</PropRow>
              <PropRow label="Shipping cost">{money(totals.shipping)}</PropRow>
              <PropRow label={percent(po.taxShipping ? "Sales tax (incl. shipping)" : "Sales tax", po.salesTaxPercent)}>{money(totals.salesTax)}</PropRow>
              <PropRow label={percent("Additional tax", po.additionalTaxPercent)}>{money(totals.additionalTax)}</PropRow>
              <PropRow label="Cost adjustment">{money(totals.adjustment)}</PropRow>
              <PropRow label="Total cost">{money(totals.total)}</PropRow>
              {inBase !== null ? <PropRow label={`In ${settings.currency}`}>{formatMoney(inBase, settings.currency)}</PropRow> : null}
            </PropSection>
          }
        >
          <PropRow label="PO ID">{`${settings.purchasePrefix}${po.number}`}</PropRow>
          <PropRow label="Status">
            <Badge color={status.color}>
              {status.label}
            </Badge>
          </PropRow>
          <PropRow label="Vendor">{po.vendor?.name}</PropRow>
          <PropRow label="Owner">{po.owner?.name}</PropRow>
          <PropRow label="Service request">
            {po.request ? (
              <div className="flex items-start justify-between gap-2">
                <span>
                  <Link href={`/requests/${po.request.number}`} className="text-indigo-700 hover:underline">
                    {formatRef(po.request, requestSettings)}
                  </Link>{" "}
                  <span className="font-normal">{po.request.subject}</span>
                </span>
                {canChangeDraft ? <ConfirmButton action={detachPurchaseRequestAction.bind(null, id)} label="✕" variant="ghost" ariaLabel="Detach the service request" className="h-6! px-1.5!" /> : null}
              </div>
            ) : canChangeDraft ? (
              <ActionForm action={purchaseRequestAction.bind(null, id)} submitLabel="Link" className="flex items-start gap-2">
                <label className="sr-only" htmlFor="po-request">
                  Service request number
                </label>
                <Input id="po-request" name="request" placeholder={`e.g. ${requestSettings.servicePrefix}12`} className="w-28" />
                <FieldError name="request" />
              </ActionForm>
            ) : null}
          </PropRow>
          <PropRow label="Contracts">
            {po.contracts.filter((l) => !l.contract.isDeleted).length
              ? po.contracts
                  .filter((l) => !l.contract.isDeleted)
                  .map((l) => (
                    <div key={l.contractId}>
                      <Link href={`/contracts/${l.contract.id}`} className="text-indigo-700 hover:underline">
                        {settings.contractPrefix}
                        {l.contract.number}
                      </Link>{" "}
                      <span className="font-normal">{l.contract.name}</span>
                    </div>
                  ))
              : null}
          </PropRow>
          <PropRow label="Cost centre">{po.costCenter?.name}</PropRow>
          <PropRow label="GL code">{po.glCode?.name}</PropRow>
          <PropRow label="Deliver to">{po.site?.name}</PropRow>
          <PropRow label="Expected">{po.expectedAt ? dayText(po.expectedAt) : null}</PropRow>
          <PropRow label={po.status === "REJECTED" ? "Rejected by" : "Approved by"}>
            {po.decidedAt ? (
              <>
                <div>{po.approvedBy?.name ?? "someone"}</div>
                <div className="text-[0.8rem] font-normal text-sd-muted">{formatDateTime(po.decidedAt)}</div>
              </>
            ) : null}
          </PropRow>
        </PropertiesPanel>
      }
    >
      {tab === "conversations" ? (
        <Conversations id={id} canNote={canNote} composing={composing} />
      ) : tab === "history" ? (
        <HistoryTab entity={{ type: "PurchaseOrder", id }} labels={HISTORY} />
      ) : (
        <div className="space-y-4">
      {po.decidedAt && po.decisionComment ? (
        <p className="text-sm">
          {po.status === "REJECTED" ? "Reason for rejecting" : "Comment from the approver"}: {po.decisionComment}
        </p>
      ) : null}

      {chain.length ? (
        <Card className="p-4">
          <h2 className="mb-2 text-sm font-semibold">Approval steps</h2>
          <ol className="space-y-1 text-sm">
            {chain.map((step, i) => (
              <li key={step.id} className="flex flex-wrap items-center gap-2">
                <span className="text-slate-500">{i + 1}.</span>
                <span className="font-medium">{step.levelName}</span>
                <Badge color={step.status === "APPROVED" ? "#16a34a" : step.status === "REJECTED" ? "#dc2626" : "#d97706"}>
                  {step.status === "APPROVED" ? "Approved" : step.status === "REJECTED" ? "Rejected" : "Waiting"}
                </Badge>
                {step.decidedBy ? (
                  <span className="text-xs text-slate-500">
                    {step.decidedBy.name} · {formatDateTime(step.decidedAt)}
                    {step.comment ? ` · ${step.comment}` : ""}
                  </span>
                ) : null}
              </li>
            ))}
          </ol>
        </Card>
      ) : null}
      {po.status === "PENDING_APPROVAL" && canApprove ? (
        <Card className="p-4">
          <h2 className="mb-2 text-sm font-semibold">Your decision</h2>
          <ActionForm action={decideAction.bind(null, id)} submitLabel="Submit decision" className="grid grid-cols-1 gap-3 sm:grid-cols-[12rem_1fr]">
            <Field label="Decision" name="decision" id="po-decision">
              <Select
                name="decision"
                id="po-decision"
                options={[
                  { value: "APPROVE", label: "Approve" },
                  { value: "REJECT", label: "Reject" },
                ]}
              />
            </Field>
            <Field label="Comment" name="comment" id="po-comment" hint="Needed when you reject.">
              <Textarea name="comment" id="po-comment" rows={2} />
              <FieldError name="comment" />
            </Field>
          </ActionForm>
        </Card>
      ) : po.status === "PENDING_APPROVAL" && mine ? (
        <p className="text-sm text-slate-500">Waiting for someone else to approve. You cannot approve your own order.</p>
      ) : po.status === "PENDING_APPROVAL" && inApproveScope ? (
        <p className="text-sm text-slate-500">The current step is for other approvers.</p>
      ) : null}

      <ActionForm action={receiveAction.bind(null, id)} hideSubmit={!(receivable && canEditOrder)} submitLabel="Record received goods" className="space-y-3 [&_td]:px-2 [&_td:first-child]:min-w-[9rem] [&_td:first-child]:pl-4 [&_th]:px-2 [&_th:first-child]:pl-4">
        {/* Phase 508: product, part number and assets stand under the line; as columns they pushed "Arrived now" out of sight beside Properties. */}
        <Table head={["Line", "Quantity", "Unit price", "Tax %", "Amount", "Received", ...(receivable && canEditOrder ? ["Arrived now"] : [])]}>
          {po.lines.map((l) => (
            <tr key={l.id}>
              <Td>
                <div className="wrap-anywhere">{l.description}</div>
                {l.product || l.service ? <div className="text-xs text-slate-500">{l.product?.name ?? `${l.service!.name} (service)`}</div> : null}
                {l.partNumber ? <div className="text-xs text-slate-500">Part no. {l.partNumber}</div> : null}
                {l.assets.length ? (
                  <div className="text-xs">
                    <span className="text-slate-500">Assets </span>
                    {l.assets.slice(0, 5).map((a) => (
                      <Link key={a.id} href={`/assets/${a.id}`} className="mr-1 text-indigo-700 hover:underline">
                        {a.tag}
                      </Link>
                    ))}
                    {l.assets.length > 5 ? `+${l.assets.length - 5} more` : ""}
                  </div>
                ) : null}
              </Td>
              <Td className="tabular-nums">{l.quantity}</Td>
              <Td className="tabular-nums">{money(Number(l.unitPrice))}</Td>
              <Td className="tabular-nums">{Number(l.taxRate) ? `${Number(l.taxRate)}%` : ""}</Td>
              <Td className="tabular-nums">{money(lineAmount(l))}</Td>
              <Td className="tabular-nums">
                {l.receivedQty} / {l.quantity}
              </Td>
              {receivable && canEditOrder ? (
                <Td>
                  {l.receivedQty < l.quantity ? (
                    <input name={`recv_${l.id}`} type="number" min={0} max={l.quantity - l.receivedQty} aria-label={`Arrived now: ${l.description}`} className="w-20 rounded-md border border-slate-300 px-2 py-1 text-sm" />
                  ) : (
                    "All in"
                  )}
                </Td>
              ) : null}
            </tr>
          ))}
        </Table>
      </ActionForm>
      <Card className="space-y-2 p-4 text-sm">
        <h2 className="font-semibold">Delivery and terms</h2>
        {[
          ["Shipping address", po.shippingAddress],
          ["Billing address", po.billingAddress],
          ["Terms", po.terms],
          ["Place", po.place],
          ["Signing authority", po.signingAuthority],
        ].map(([label, value]) =>
          value ? (
            <div key={label}>
              <div className="text-xs text-slate-500">{label}</div>
              <div className="whitespace-pre-wrap">{value}</div>
            </div>
          ) : null,
        )}
        {!po.shippingAddress && !po.billingAddress && !po.terms && !po.place && !po.signingAuthority ? <p className="text-slate-500">Nothing recorded.</p> : null}
      </Card>
      <BillingSection po={po} totals={{ total: totals.total, ...owed }} money={money} canEdit={canEditOrder} />
      {po.notes ? <p className="text-sm whitespace-pre-wrap text-slate-700">{po.notes}</p> : null}
      <RecordFieldValues module="PURCHASE" values={po.customFields} />
        </div>
      )}
    </RecordScreen>
  );
}

/** Mails sent about the order and its notes, with Add Note and the Email the PO Owner / Vendor form. */
async function Conversations({ id, canNote, composing }: { id: string; canNote: boolean; composing: ComposeKind | null }) {
  const [items, draft] = await Promise.all([purchaseConversations(id), composing ? composeDraft(id, composing) : null]);
  return (
    <div className="max-w-3xl space-y-4">
      {composing && draft?.to ? (
        <Card className="p-4">
          <h2 className="mb-2 text-sm font-semibold">{composing === "owner" ? "Email the PO Owner" : "Email the PO Vendor"}</h2>
          <ActionForm action={sendPurchaseEmailAction.bind(null, id, composing)} submitLabel="Send" className="space-y-3">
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
      {canNote ? (
        <Card className="p-4" id="add-note">
          <h2 className="mb-2 text-sm font-semibold">Add Note</h2>
          <ActionForm action={addPurchaseNoteAction.bind(null, id)} submitLabel="Add note" className="space-y-2">
            <Field label="Note" name="body" id="purchase-note">
              <Textarea name="body" id="purchase-note" rows={3} />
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

const BILLABLE = ["ORDERED", "PARTLY_RECEIVED", "RECEIVED", "CLOSED"];

function BillingSection({
  po,
  totals,
  money,
  canEdit,
}: {
  po: {
    id: string;
    status: string;
    invoices: { id: string; number: string; invoiceDate: Date; dueDate: Date | null; amount: unknown }[];
    payments: { id: string; paidAt: Date; amount: unknown; method: string | null; reference: string | null; invoice: { number: string } | null }[];
  };
  totals: { total: number; invoiced: number; paid: number; owed: number };
  money: (n: number) => string;
  canEdit: boolean;
}) {
  const billable = BILLABLE.includes(po.status);
  if (!billable && !po.invoices.length && !po.payments.length) return null;
  const d = (x: Date | null) => (x ? dayText(x) : "");
  return (
    <section className="space-y-3">
      <h2 className="font-semibold">Invoices and payments</h2>
      <p className="text-sm text-slate-600">
        Invoiced {money(totals.invoiced)} · paid {money(totals.paid)} · <span className="font-medium">still owed {money(totals.owed)}</span> of {money(totals.total)}
      </p>
      <div className="@container">
      <div className="grid grid-cols-1 gap-4 @3xl:grid-cols-2">
        <Card className="space-y-3 p-4">
          <h3 className="text-sm font-semibold">Invoices</h3>
          <Table head={["Invoice", "Date", "Due", "Amount", ""]} empty="No invoices yet.">
            {po.invoices.map((i) => (
              <tr key={i.id}>
                <Td>{i.number}</Td>
                <Td>{d(i.invoiceDate)}</Td>
                <Td>{d(i.dueDate)}</Td>
                <Td className="tabular-nums">{money(Number(i.amount))}</Td>
                <Td className="text-right">{canEdit ? <ConfirmButton action={removeBillingAction.bind(null, po.id, "invoice", i.id)} label="Remove" variant="ghost" /> : null}</Td>
              </tr>
            ))}
          </Table>
          {canEdit && billable ? (
            <ActionForm action={invoiceAction.bind(null, po.id)} submitLabel="Add invoice" className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              <Field label="Invoice number" name="number" id="inv-number">
                <Input id="inv-number" name="number" maxLength={80} />
                <FieldError name="number" />
              </Field>
              <Field label="Amount" name="amount" id="inv-amount">
                <Input id="inv-amount" name="amount" inputMode="decimal" />
                <FieldError name="amount" />
              </Field>
              <Field label="Invoice date" name="invoiceDate" id="inv-date">
                <Input id="inv-date" name="invoiceDate" type="date" />
                <FieldError name="invoiceDate" />
              </Field>
              <Field label="Due date" name="dueDate" id="inv-due">
                <Input id="inv-due" name="dueDate" type="date" />
                <FieldError name="dueDate" />
              </Field>
            </ActionForm>
          ) : null}
        </Card>
        <Card className="space-y-3 p-4">
          <h3 className="text-sm font-semibold">Payments</h3>
          <Table head={["Paid on", "Amount", "Invoice", "Method", ""]} empty="No payments yet.">
            {po.payments.map((p) => (
              <tr key={p.id}>
                <Td>{d(p.paidAt)}</Td>
                <Td className="tabular-nums">{money(Number(p.amount))}</Td>
                <Td>{p.invoice?.number ?? ""}</Td>
                <Td>{[p.method, p.reference].filter(Boolean).join(" · ")}</Td>
                <Td className="text-right">{canEdit ? <ConfirmButton action={removeBillingAction.bind(null, po.id, "payment", p.id)} label="Remove" variant="ghost" /> : null}</Td>
              </tr>
            ))}
          </Table>
          {canEdit && billable ? (
            <ActionForm action={paymentAction.bind(null, po.id)} submitLabel="Add payment" className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              <Field label="Paid on" name="paidAt" id="pay-date">
                <Input id="pay-date" name="paidAt" type="date" />
                <FieldError name="paidAt" />
              </Field>
              <Field label="Payment amount" name="amount" id="pay-amount">
                <Input id="pay-amount" name="amount" inputMode="decimal" />
                <FieldError name="amount" />
              </Field>
              <Field label="For invoice" name="invoiceId" id="pay-invoice">
                <Select id="pay-invoice" name="invoiceId" options={po.invoices.map((i) => ({ value: i.id, label: i.number }))} placeholder="— None —" />
                <FieldError name="invoiceId" />
              </Field>
              <Field label="Method and reference" name="method" id="pay-method">
                <Input id="pay-method" name="method" placeholder="Bank transfer" maxLength={80} />
              </Field>
            </ActionForm>
          ) : null}
        </Card>
      </div>
      </div>
    </section>
  );
}
