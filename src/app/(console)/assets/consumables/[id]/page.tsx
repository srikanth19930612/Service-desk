import Link from "next/link";
import { notFound } from "next/navigation";
import { ActionForm, FieldError } from "@/components/action-form";
import { Card, Field, Input, PageHeader, Select, Table, Td } from "@/components/ui";
import { UserPicker } from "@/components/user-picker";
import { loadAssetOptions } from "@/lib/assets/options";
import { requireUser } from "@/lib/auth/session";
import { allocated, consumableWhereFor, listBatches } from "@/lib/consumables";
import { db } from "@/lib/db";
import { formatRef } from "@/lib/requests/ref";
import { getSetting } from "@/lib/settings";
import { formatDateTime } from "@/lib/time";
import { changeAllocationAction, moveStockAction, saveConsumableAction } from "../actions";
import { ConsumableForm } from "../consumable-form";

const KIND: Record<string, string> = { RECEIVE: "Received", ISSUE: "Issued", ADJUST: "Recounted" };

/** The lots in stock, earliest expiry first (a recount leaves them alone). */
async function Batches({ id, unit }: { id: string; unit: string }) {
  const batches = await listBatches(id);
  const day = (d: Date | null) => (d ? d.toISOString().slice(0, 10) : "—");
  return (
    <div>
      <h2 className="mb-2 font-semibold">Batches</h2>
      <Table head={["Lot", "In stock", "Expires", "Received"]} empty="No batches received yet.">
        {batches.map((b) => (
          <tr key={b.id} className={b.quantity === 0 ? "text-slate-400" : undefined}>
            <Td>{b.lot}</Td>
            <Td className="tabular-nums">
              {b.quantity} {unit}
            </Td>
            <Td>{day(b.expiresAt)}</Td>
            <Td>{formatDateTime(b.createdAt)}</Td>
          </tr>
        ))}
      </Table>
    </div>
  );
}

export default async function ConsumablePage({ params }: PageProps<"/assets/consumables/[id]">) {
  const user = await requireUser();
  const { id } = await params;
  const view = consumableWhereFor(user, "view");
  const c = view ? await db.consumable.findFirst({ where: { AND: [view, { id }] }, include: { site: { select: { name: true } }, vendor: { select: { name: true } } } }) : null;
  if (!c) notFound();
  const edit = consumableWhereFor(user, "edit");
  const [canEdit, movements, options, settings, departments] = await Promise.all([
    edit ? db.consumable.count({ where: { AND: [edit, { id }] } }).then(Boolean) : false,
    db.consumableMovement.findMany({
      where: { consumableId: id },
      orderBy: { createdAt: "desc" },
      take: 100,
      include: {
        user: { select: { name: true } },
        department: { select: { name: true } },
        actor: { select: { name: true } },
        request: { select: { number: true, kind: true } },
        corrections: { select: { quantity: true } },
      },
    }),
    loadAssetOptions(),
    getSetting("requests"),
    db.department.findMany({ orderBy: { name: "asc" }, select: { id: true, name: true } }),
  ]);
  const low = c.reorderLevel > 0 && c.quantity <= c.reorderLevel;
  return (
    <div className="space-y-4">
      <PageHeader back={{ href: "/assets/consumables", label: "Consumables" }} title={c.name} description={[c.category, c.site?.name, c.vendor?.name, c.location, c.barcode ? `Barcode ${c.barcode}` : null].filter(Boolean).join(" · ") || undefined} />
      <div className="flex flex-wrap items-baseline gap-4">
        <p className={`text-3xl font-semibold tabular-nums ${low ? "text-red-700" : "text-slate-900"}`}>
          {c.quantity} <span className="text-base font-normal text-slate-500">{c.unit} in stock</span>
        </p>
        {low ? <span className="rounded bg-red-100 px-2 py-0.5 text-sm text-red-700">At or below the reorder level ({c.reorderLevel})</span> : null}
      </div>

      {canEdit ? (
        <div className="grid gap-4 lg:grid-cols-3">
          <Card className="p-4">
            <h2 className="mb-2 font-semibold">Receive stock</h2>
            <ActionForm action={moveStockAction.bind(null, c.id, "RECEIVE")} submitLabel="Receive" className="space-y-3">
              <Field label="Quantity received" name="quantity" id="receive-quantity">
                <Input id="receive-quantity" name="quantity" type="number" min={1} defaultValue={c.reorderQuantity ?? ""} />
                <FieldError name="quantity" />
              </Field>
              {c.trackBatches ? (
                <>
                  <Field label="Batch / lot" name="lot" id="receive-lot">
                    <Input id="receive-lot" name="lot" maxLength={80} />
                    <FieldError name="lot" />
                  </Field>
                  <Field label="Expires (optional)" name="expiresAt" id="receive-expires">
                    <Input id="receive-expires" name="expiresAt" type="date" />
                  </Field>
                </>
              ) : null}
              <Field label="Note (optional)" name="note" id="receive-note">
                <Input id="receive-note" name="note" maxLength={500} placeholder="e.g. PO-12" />
              </Field>
            </ActionForm>
          </Card>
          <Card className="p-4">
            <h2 className="mb-2 font-semibold">Issue to someone or a department</h2>
            <ActionForm action={moveStockAction.bind(null, c.id, "ISSUE")} submitLabel="Issue" className="space-y-3">
              <Field label="Quantity issued" name="quantity" id="issue-quantity">
                <Input id="issue-quantity" name="quantity" type="number" min={1} defaultValue={1} />
                <FieldError name="quantity" />
              </Field>
              {c.trackBatches ? (
                <Field label="From lot (optional)" name="lot" id="issue-lot" hint="Empty: the earliest-expiring lots go first.">
                  <Input id="issue-lot" name="lot" maxLength={80} />
                  <FieldError name="lot" />
                </Field>
              ) : null}
              <div>
                <span className="block text-sm font-medium text-slate-700">Issued to</span>
                <UserPicker name="userId" label="Issued to" />
                <FieldError name="userId" />
              </div>
              <Field label="Or a department" name="departmentId" id="issue-department">
                <Select id="issue-department" name="departmentId" options={departments.map((d) => ({ value: d.id, label: d.name }))} placeholder="None" />
                <FieldError name="departmentId" />
              </Field>
              <Field label="For request (optional)" name="requestNumber" id="issue-request">
                <Input id="issue-request" name="requestNumber" inputMode="numeric" placeholder="Request number" />
                <FieldError name="requestNumber" />
              </Field>
              <Field label="Note (optional)" name="note" id="issue-note">
                <Input id="issue-note" name="note" maxLength={500} />
              </Field>
            </ActionForm>
          </Card>
          <Card className="p-4">
            <h2 className="mb-2 font-semibold">Recount</h2>
            <ActionForm action={moveStockAction.bind(null, c.id, "ADJUST")} submitLabel="Save count" className="space-y-3">
              <Field label="Counted stock" name="quantity" id="adjust-quantity">
                <Input id="adjust-quantity" name="quantity" type="number" min={0} defaultValue={c.quantity} />
                <FieldError name="quantity" />
              </Field>
              <Field label="Reason" name="note" id="adjust-note">
                <Input id="adjust-note" name="note" maxLength={500} placeholder="e.g. Quarterly count" />
                <FieldError name="note" />
              </Field>
            </ActionForm>
          </Card>
        </div>
      ) : null}

      {c.trackBatches ? <Batches id={c.id} unit={c.unit} /> : null}

      <div>
        <h2 className="mb-2 font-semibold">Stock history</h2>
        <Table head={["When", "What", "Change", "After", "To / for", "By", "Note", ""]} empty="No stock movements yet.">
          {movements.map((m) => (
            <tr key={m.id}>
              <Td className="whitespace-nowrap">{formatDateTime(m.createdAt)}</Td>
              <Td>{m.correctsId ? "Allocation changed" : KIND[m.kind]}</Td>
              <Td className={`tabular-nums ${m.quantity < 0 ? "text-red-700" : "text-green-700"}`}>{m.quantity > 0 ? `+${m.quantity}` : m.quantity}</Td>
              <Td className="tabular-nums">{m.balance}</Td>
              <Td>
                {m.user?.name ?? (m.department ? `${m.department.name} (department)` : "")}
                {m.request ? (
                  <>
                    {m.user || m.department ? " · " : ""}
                    <Link href={`/requests/${m.request.number}`} className="text-indigo-700 hover:underline">
                      {formatRef(m.request, settings)}
                    </Link>
                  </>
                ) : null}
              </Td>
              <Td>{m.actor?.name ?? "—"}</Td>
              <Td className="text-slate-500">{m.note ?? ""}</Td>
              <Td className="text-right">
                {canEdit && m.kind === "ISSUE" && !m.correctsId && !c.trackBatches ? (
                  <details>
                    <summary className="cursor-pointer text-sm text-indigo-700">Change</summary>
                    <ActionForm action={changeAllocationAction.bind(null, c.id, m.id)} submitLabel="Save allocation" className="mt-2 space-y-2 text-left">
                      <Field label="Amount given" name="quantity" id={`alloc-${m.id}`}>
                        <Input id={`alloc-${m.id}`} name="quantity" type="number" min={0} defaultValue={allocated(m)} />
                        <FieldError name="quantity" />
                      </Field>
                      <Field label="Note (optional)" name="note" id={`alloc-note-${m.id}`}>
                        <Input id={`alloc-note-${m.id}`} name="note" maxLength={500} />
                      </Field>
                    </ActionForm>
                  </details>
                ) : null}
              </Td>
            </tr>
          ))}
        </Table>
      </div>

      {canEdit ? (
        <Card className="p-4">
          <h2 className="mb-3 font-semibold">Details</h2>
          <ConsumableForm
            action={saveConsumableAction.bind(null, c.id)}
            values={{ ...c, unitCost: c.unitCost ? c.unitCost.toString() : null }}
            sites={options.site}
            vendors={options.vendor}
            submitLabel="Save details"
          />
        </Card>
      ) : null}
    </div>
  );
}
