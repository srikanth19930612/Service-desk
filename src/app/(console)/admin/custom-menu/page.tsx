import Link from "next/link";
import { ActionForm, ConfirmButton, FieldError } from "@/components/action-form";
import { Badge, Field, Input, PageHeader, Select, Table, Td } from "@/components/ui";
import { requireAdmin } from "@/lib/auth/session";
import { ACTION_KINDS, type ActionKind } from "@/lib/automation/actions";
import { db } from "@/lib/db";
import { addMenuItem, deleteMenuItem, toggleMenuItem } from "./actions";

export default async function CustomMenuPage() {
  await requireAdmin("admin.automation");
  const [items, actions] = await Promise.all([
    db.customMenuItem.findMany({ orderBy: [{ sortOrder: "asc" }, { label: "asc" }], include: { action: { select: { name: true, kind: true } } } }),
    db.customAction.findMany({ where: { isActive: true }, orderBy: { name: "asc" }, select: { id: true, name: true, kind: true } }),
  ]);
  return (
    <div>
      <PageHeader title="Custom menu" description="Entries in a request's More actions menu that run a custom action by hand. Technicians who may edit the request see them." />
      <ActionForm action={addMenuItem} submitLabel="Add to the menu" className="mb-6 grid max-w-3xl gap-3 sm:grid-cols-[1fr_1fr_6rem_auto]">
        <Field label="Label" name="label">
          <Input name="label" placeholder="e.g. Notify the vendor" required />
          <FieldError name="label" />
        </Field>
        <Field label="Runs" name="actionId">
          <Select name="actionId" options={actions.map((a) => ({ value: a.id, label: `${a.name} (${ACTION_KINDS[a.kind as ActionKind] ?? a.kind})` }))} placeholder="— choose an action —" />
          <FieldError name="actionId" />
        </Field>
        <Field label="Order" name="sortOrder">
          <Input name="sortOrder" type="number" min={0} defaultValue={items.length} />
        </Field>
      </ActionForm>
      {actions.length === 0 ? (
        <p className="mb-4 text-sm text-slate-500">
          <Link href="/admin/custom-actions" className="text-indigo-700 hover:underline">
            Create a custom action
          </Link>{" "}
          first.
        </p>
      ) : null}
      <Table head={["Label", "Runs", "Order", "Status", ""]}>
        {items.length === 0 ? (
          <tr>
            <Td colSpan={5} className="text-slate-500">
              The menu has no custom entries.
            </Td>
          </tr>
        ) : null}
        {items.map((i) => (
          <tr key={i.id}>
            <Td className="font-medium">{i.label}</Td>
            <Td className="text-slate-600">
              {i.action.name} <span className="text-xs">({ACTION_KINDS[i.action.kind as ActionKind] ?? i.action.kind})</span>
            </Td>
            <Td>{i.sortOrder}</Td>
            <Td>{i.isActive ? <Badge color="#16a34a">Shown</Badge> : <Badge color="#94a3b8">Hidden</Badge>}</Td>
            <Td>
              <div className="flex gap-2">
                <ConfirmButton action={toggleMenuItem.bind(null, i.id)} label={i.isActive ? "Hide" : "Show"} variant="ghost" />
                <ConfirmButton action={deleteMenuItem.bind(null, i.id)} label="Remove" variant="ghost" confirm={`Remove "${i.label}" from the menu?`} />
              </div>
            </Td>
          </tr>
        ))}
      </Table>
    </div>
  );
}
