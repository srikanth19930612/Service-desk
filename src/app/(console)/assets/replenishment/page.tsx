import Link from "next/link";
import { notFound } from "next/navigation";
import { ActionForm } from "@/components/action-form";
import { PageHeader, Table, Td } from "@/components/ui";
import { can, requireUser } from "@/lib/auth/session";
import { lowStock, suggestedQuantity } from "@/lib/replenishment";
import { restockAction } from "./actions";

export default async function ReplenishmentPage() {
  const user = await requireUser();
  const rows = await lowStock(user);
  if (!rows) notFound();
  const mayOrder = can(user, "purchases", "create");
  const table = (
    <Table head={[...(mayOrder ? [""] : []), "Consumable", "Site", "Vendor", "In stock", "Reorder level", "Suggested order"]} empty="Nothing is below its reorder level.">
      {rows.map((c) => (
        <tr key={c.id}>
          {mayOrder ? (
            <Td>
              <input type="checkbox" name="ids" value={c.id} defaultChecked aria-label={`Order ${c.name}`} />
            </Td>
          ) : null}
          <Td>
            <Link href={`/assets/consumables/${c.id}`} className="text-indigo-700 hover:underline">
              {c.name}
            </Link>
          </Td>
          <Td>{c.site?.name ?? ""}</Td>
          <Td>{c.vendor?.name ?? <span className="text-slate-400">None</span>}</Td>
          <Td className={`tabular-nums ${c.quantity === 0 ? "font-medium text-red-700" : ""}`}>
            {c.quantity} {c.unit}
          </Td>
          <Td className="tabular-nums">{c.reorderLevel}</Td>
          <Td className="tabular-nums">{suggestedQuantity(c)}</Td>
        </tr>
      ))}
    </Table>
  );
  return (
    <div className="space-y-4">
      <Link href="/assets/consumables" className="text-sm text-indigo-700 hover:underline">
        ← Consumables
      </Link>
      <PageHeader title="Replenishment" description="Consumables at or below their reorder level. Start draft purchase orders for them, one per vendor." />
      {mayOrder && rows.length ? (
        <ActionForm action={restockAction} submitLabel="Start purchase orders" className="space-y-3">
          {table}
        </ActionForm>
      ) : (
        table
      )}
    </div>
  );
}
