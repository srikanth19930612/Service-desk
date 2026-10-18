import { moneyFormatter } from "@/lib/money";
import { RecordFieldValues } from "@/components/record-field-inputs";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ActionForm, ConfirmButton, FieldError } from "@/components/action-form";
import { Badge, ButtonLink, Card, Field, Select, Table, Td, Textarea } from "@/components/ui";
import { HistoryTab } from "@/components/work-tabs";
import { can, requireUser } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { canDecideStep, orderTotal, PURCHASE_STATUS_LABEL, purchaseWhereFor } from "@/lib/purchases/service";
import { getSetting } from "@/lib/settings";
import { formatDateTime } from "@/lib/time";
import { cancelAction, decideAction, orderedAction, receiveAction, submitAction } from "../actions";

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
};

export default async function PurchasePage({ params }: PageProps<"/purchases/[id]">) {
  const money = await moneyFormatter();
  const user = await requireUser();
  const { id } = await params;
  const scope = purchaseWhereFor(user, "view");
  const po = scope
    ? await db.purchaseOrder.findFirst({
        where: { AND: [scope, { id }] },
        include: {
          vendor: { select: { name: true } },
          requestedBy: { select: { name: true } },
          approvedBy: { select: { name: true } },
          costCenter: { select: { name: true } },
          glCode: { select: { name: true } },
          site: { select: { name: true } },
          lines: { orderBy: { sortOrder: "asc" }, include: { product: { select: { name: true } }, assets: { select: { id: true, tag: true } } } },
        },
      })
    : null;
  if (!po) notFound();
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
    <div className="space-y-4">
      <Link href="/purchases" className="text-sm text-indigo-700 hover:underline">
        ← Purchase orders
      </Link>
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <div className="flex flex-wrap items-center gap-2 text-sm text-slate-500">
            <span className="font-medium">
              {settings.purchasePrefix}
              {po.number}
            </span>
            <Badge color={status.color}>{status.label}</Badge>
          </div>
          <h1 className="mt-1 text-xl font-semibold text-slate-900">{po.title}</h1>
          <p className="text-sm text-slate-500">
            Raised by {po.requestedBy.name} on {formatDateTime(po.createdAt)} · {po.vendor?.name ?? "no vendor"} · total {money(orderTotal(po.lines))}
          </p>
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
        </div>
        <div className="flex flex-wrap gap-2">
          {canChangeDraft && (po.status === "DRAFT" || po.status === "REJECTED") ? (
            <ButtonLink href={`/purchases/${id}/edit`} variant="secondary">
              Edit
            </ButtonLink>
          ) : null}
          {mine && po.status === "DRAFT" ? <ConfirmButton action={submitAction.bind(null, id)} label="Send for approval" /> : null}
          {canEditOrder && po.status === "APPROVED" ? <ConfirmButton action={orderedAction.bind(null, id)} label="Mark as ordered" /> : null}
          {canChangeDraft && !["RECEIVED", "PARTLY_RECEIVED", "CANCELLED"].includes(po.status) ? (
            <ConfirmButton action={cancelAction.bind(null, id)} label="Cancel order" variant="ghost" confirm="Cancel this purchase order?" />
          ) : null}
        </div>
      </div>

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
        <Table head={["Line", "Product", "Quantity", "Unit price", "Amount", "Received", ...(receivable && canEditOrder ? ["Arrived now"] : []), "Assets"]}>
          {po.lines.map((l) => (
            <tr key={l.id}>
              <Td>{l.description}</Td>
              <Td>{l.product?.name ?? "—"}</Td>
              <Td className="tabular-nums">{l.quantity}</Td>
              <Td className="tabular-nums">{money(Number(l.unitPrice))}</Td>
              <Td className="tabular-nums">{money(l.quantity * Number(l.unitPrice))}</Td>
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
      {po.notes ? <p className="text-sm whitespace-pre-wrap text-slate-700">{po.notes}</p> : null}
      <RecordFieldValues module="PURCHASE" values={po.customFields} />
      <section>
        <h2 className="mb-2 font-semibold">History</h2>
        <HistoryTab entity={{ type: "PurchaseOrder", id }} labels={HISTORY} />
      </section>
    </div>
  );
}
