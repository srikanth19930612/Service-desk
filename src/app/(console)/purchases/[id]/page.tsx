import { ChevronLeft, ShoppingCart } from "lucide-react";
import { lineAmount, orderTotals, paymentState } from "@/lib/purchases/totals";
import { moneyFormatter } from "@/lib/money";
import { RecordFieldValues } from "@/components/record-field-inputs";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ActionForm, ConfirmButton, FieldError } from "@/components/action-form";
import { Badge, ButtonLink, Card, Field, Input, Select, Table, Td, Textarea } from "@/components/ui";
import { RecordScreen } from "@/components/screens";
import { HistoryTab } from "@/components/work-tabs";
import { can, requireUser } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { canDecideStep, PURCHASE_STATUS_LABEL, purchaseWhereFor } from "@/lib/purchases/service";
import { getSetting } from "@/lib/settings";
import { formatDateTime } from "@/lib/time";
import { cancelAction, closeAction, decideAction, duplicatePurchaseAction, invoiceAction, orderedAction, paymentAction, receiveAction, removeBillingAction, submitAction } from "../actions";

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
  "purchase.invoiced": "Invoice recorded",
  "purchase.paid": "Payment recorded",
  "purchase.invoice_removed": "Invoice removed",
  "purchase.payment_removed": "Payment removed",
};

export default async function PurchasePage({ params }: PageProps<"/purchases/[id]">) {
  const user = await requireUser();
  const { id } = await params;
  const scope = purchaseWhereFor(user, "view");
  const po = scope
    ? await db.purchaseOrder.findFirst({
        where: { AND: [scope, { id }] },
        include: {
          vendor: { select: { name: true } },
          requestedBy: { select: { name: true } },
          owner: { select: { name: true } },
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
  // Amounts in the order's own currency when it has one.
  const money = await moneyFormatter(po.currency);
  const totals = orderTotals(po.lines, po);
  const owed = paymentState(totals.total, po.invoices, po.payments);
  const settings = await getSetting("operations");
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
  const status = PURCHASE_STATUS_LABEL[po.status];
  const receivable = po.status === "ORDERED" || po.status === "PARTLY_RECEIVED";

  return (
    <RecordScreen
      actions={
        <>
          <ButtonLink href="/purchases" variant="ghost" className="-ml-2 px-2">
            <ChevronLeft className="h-4 w-4" aria-hidden /> Purchase orders
          </ButtonLink>
          {canChangeDraft && (po.status === "DRAFT" || po.status === "REJECTED") ? (
            <ButtonLink href={`/purchases/${id}/edit`} variant="secondary">
              Edit
            </ButtonLink>
          ) : null}
          {mine && po.status === "DRAFT" ? <ConfirmButton action={submitAction.bind(null, id)} label="Send for approval" /> : null}
          {can(user, "purchases", "create") ? <ConfirmButton action={duplicatePurchaseAction.bind(null, id)} label="Duplicate" variant="secondary" confirm="Create a new draft order with the same details and lines?" /> : null}
          {canEditOrder && po.status === "APPROVED" ? <ConfirmButton action={orderedAction.bind(null, id)} label="Mark as ordered" /> : null}
          {canEditOrder && (po.status === "RECEIVED" || po.status === "PARTLY_RECEIVED") ? <ConfirmButton action={closeAction.bind(null, id)} label="Close order" confirm="Close this purchase order? Nothing more will be received on it." /> : null}
          {canChangeDraft && !["RECEIVED", "PARTLY_RECEIVED", "CANCELLED"].includes(po.status) ? (
            <ConfirmButton action={cancelAction.bind(null, id)} label="Cancel order" variant="ghost" confirm="Cancel this purchase order?" />
          ) : null}
        </>
      }
      icon={<ShoppingCart className="h-5 w-5" aria-hidden />}
      reference={`${settings.purchasePrefix}${po.number}`}
      title={po.title}
      badges={
        <>
            <Badge color={status.color}>{status.label}</Badge>
        </>
      }
      meta={
        <>
            Raised by {po.requestedBy.name} on {formatDateTime(po.createdAt)}
            {po.owner ? ` · owner ${po.owner.name}` : ""} · {po.vendor?.name ?? "no vendor"} · total {money(totals.total)}
            {po.currency ? ` (${po.currency})` : ""}
        </>
      }
    >
          <p className="text-sm text-slate-500">
            {[po.costCenter && `Cost centre ${po.costCenter.name}`, po.glCode && `GL ${po.glCode.name}`, po.site && `Deliver to ${po.site.name}`, po.expectedAt && `Expected ${po.expectedAt.toISOString().slice(0, 10)}`]
              .filter(Boolean)
              .join(" · ")}
          </p>
          {po.decidedAt ? (
            <p className="text-sm">
              {po.status === "REJECTED" ? "Rejected" : "Approved"} by {po.approvedBy?.name ?? "someone"} on {formatDateTime(po.decidedAt)}
              {po.decisionComment ? `: ${po.decisionComment}` : ""}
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
          <ActionForm action={decideAction.bind(null, id)} submitLabel="Submit decision" className="grid gap-3 sm:grid-cols-[12rem_1fr]">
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

      <ActionForm action={receiveAction.bind(null, id)} hideSubmit={!(receivable && canEditOrder)} submitLabel="Record received goods" className="space-y-3">
        <Table head={["Line", "Product", "Part no.", "Quantity", "Unit price", "Tax %", "Amount", "Received", ...(receivable && canEditOrder ? ["Arrived now"] : []), "Assets"]}>
          {po.lines.map((l) => (
            <tr key={l.id}>
              <Td>{l.description}</Td>
              <Td>{l.product?.name ?? (l.service ? `${l.service.name} (service)` : "—")}</Td>
              <Td>{l.partNumber ?? ""}</Td>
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
              <Td className="text-xs">
                {l.assets.slice(0, 5).map((a) => (
                  <Link key={a.id} href={`/assets/${a.id}`} className="mr-1 text-indigo-700 hover:underline">
                    {a.tag}
                  </Link>
                ))}
                {l.assets.length > 5 ? `+${l.assets.length - 5} more` : ""}
              </Td>
            </tr>
          ))}
        </Table>
      </ActionForm>
      <div className="grid gap-4 md:grid-cols-2">
        <Card className="p-4 text-sm">
          <h2 className="mb-2 font-semibold">Totals</h2>
          <dl className="grid grid-cols-[1fr_auto] gap-x-6 gap-y-1">
            {(
              [
                ["Sub total", totals.subTotal],
                [`Discount${Number(po.discountPercent) ? ` (${Number(po.discountPercent)}%)` : ""}`, -totals.discount],
                ["Total (net)", totals.net],
                ["Shipping cost", totals.shipping],
                [`Sales tax${Number(po.salesTaxPercent) ? ` (${Number(po.salesTaxPercent)}%)` : ""}`, totals.salesTax],
                [`Additional tax${Number(po.additionalTaxPercent) ? ` (${Number(po.additionalTaxPercent)}%)` : ""}`, totals.additionalTax],
                ["Cost adjustment", totals.adjustment],
              ] as const
            ).map(([label, value]) => (
              <div key={label} className="contents">
                <dt className="text-slate-500">{label}</dt>
                <dd className="text-right tabular-nums">{money(value)}</dd>
              </div>
            ))}
            <dt className="font-semibold">Total cost</dt>
            <dd className="text-right font-semibold tabular-nums">{money(totals.total)}</dd>
          </dl>
        </Card>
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
      </div>
      <BillingSection po={po} totals={{ total: totals.total, ...owed }} money={money} canEdit={canEditOrder} />
      {po.notes ? <p className="text-sm whitespace-pre-wrap text-slate-700">{po.notes}</p> : null}
      <RecordFieldValues module="PURCHASE" values={po.customFields} />
      <section>
        <h2 className="mb-2 font-semibold">History</h2>
        <HistoryTab entity={{ type: "PurchaseOrder", id }} labels={HISTORY} />
      </section>
    </RecordScreen>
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
  const d = (x: Date | null) => (x ? x.toISOString().slice(0, 10) : "");
  return (
    <section className="space-y-3">
      <h2 className="font-semibold">Invoices and payments</h2>
      <p className="text-sm text-slate-600">
        Invoiced {money(totals.invoiced)} · paid {money(totals.paid)} · <span className="font-medium">still owed {money(totals.owed)}</span> of {money(totals.total)}
      </p>
      <div className="grid gap-4 lg:grid-cols-2">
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
            <ActionForm action={invoiceAction.bind(null, po.id)} submitLabel="Add invoice" className="grid gap-2 sm:grid-cols-2">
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
            <ActionForm action={paymentAction.bind(null, po.id)} submitLabel="Add payment" className="grid gap-2 sm:grid-cols-2">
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
    </section>
  );
}
