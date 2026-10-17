import Link from "next/link";
import { notFound } from "next/navigation";
import { ActionForm, ConfirmButton, FieldError } from "@/components/action-form";
import { Checkbox, Field, Input, PageHeader, Table, Td, Textarea } from "@/components/ui";
import { requireAdmin } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { addHoliday, deleteHoliday, deleteHolidayGroup, saveHolidayGroup } from "../actions";

export default async function HolidayGroupEdit({ params }: PageProps<"/admin/holidays/[id]">) {
  await requireAdmin("admin.organization");
  const { id } = await params;
  const isNew = id === "new";
  const group = isNew
    ? null
    : await db.holidayGroup.findUnique({ where: { id }, include: { holidays: { orderBy: { date: "asc" } } } });
  if (!isNew && !group) notFound();

  return (
    <div>
      <Link href="/admin/holidays" className="text-sm text-indigo-700 hover:underline">
        ← Holiday groups
      </Link>
      <PageHeader
        title={isNew ? "New holiday group" : group!.name}
        actions={
          !isNew ? (
            <ConfirmButton action={deleteHolidayGroup.bind(null, id)} label="Delete" variant="danger" confirm="Delete this group and its holidays?" />
          ) : null
        }
      />
      <ActionForm action={saveHolidayGroup.bind(null, isNew ? null : id)}>
        <Field label="Name" name="name">
          <Input name="name" defaultValue={group?.name} required />
          <FieldError name="name" />
        </Field>
        <Field label="Description" name="description">
          <Textarea name="description" defaultValue={group?.description ?? undefined} />
        </Field>
        <Checkbox name="isDefault" label="Default for sites without their own holiday group" defaultChecked={group?.isDefault} />
      </ActionForm>

      {group ? (
        <section className="mt-10 max-w-2xl">
          <h2 className="mb-3 text-lg font-semibold">Holidays</h2>
          <Table head={["Date", "Name", "Repeats yearly", ""]} empty="No holidays in this group yet.">
            {group.holidays.map((h) => (
              <tr key={h.id}>
                <Td>{h.date.toISOString().slice(0, 10)}</Td>
                <Td>{h.name}</Td>
                <Td>{h.recurring ? "Yes" : "No"}</Td>
                <Td className="text-right">
                  <ConfirmButton action={deleteHoliday.bind(null, group.id, h.id)} label="Remove" variant="ghost" />
                </Td>
              </tr>
            ))}
          </Table>
          <h3 className="mt-6 mb-2 font-medium">Add holiday</h3>
          <ActionForm action={addHoliday.bind(null, group.id)} submitLabel="Add holiday" className="grid max-w-2xl gap-3 sm:grid-cols-2">
            <Field label="Name" name="name">
              <Input name="name" required />
              <FieldError name="name" />
            </Field>
            <Field label="Date" name="date">
              <Input name="date" type="date" required />
              <FieldError name="date" />
            </Field>
            <Checkbox name="recurring" label="Repeats every year on this date" />
          </ActionForm>
        </section>
      ) : null}
    </div>
  );
}
