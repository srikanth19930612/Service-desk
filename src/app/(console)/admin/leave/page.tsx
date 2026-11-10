import { ActionForm, ConfirmButton, FieldError } from "@/components/action-form";
import { Field, Input, PageHeader, Select, Table, Td } from "@/components/ui";
import { requireAdmin } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { leaveDayDefaults } from "@/lib/leave";
import { daysAgo, formatDateTime } from "@/lib/time";
import { addLeave, deleteLeave } from "./actions";

export default async function LeavePage({ searchParams }: PageProps<"/admin/leave">) {
  await requireAdmin("admin.automation");
  // "Mark unavailability" on the availability chart opens this form for a technician and day.
  const sp = await searchParams;
  const day = leaveDayDefaults(sp.date);
  const forUser = typeof sp.userId === "string" ? sp.userId : "";
  const [entries, types, technicians] = await Promise.all([
    db.technicianUnavailability.findMany({
      where: { endsAt: { gt: daysAgo(30) } },
      orderBy: { startsAt: "asc" },
      include: { user: { select: { name: true } }, type: { select: { name: true } } },
    }),
    db.unavailabilityType.findMany({ where: { isActive: true }, orderBy: [{ sortOrder: "asc" }, { name: "asc" }], select: { id: true, name: true } }),
    db.user.findMany({ where: { userType: "TECHNICIAN", isActive: true }, orderBy: { name: "asc" }, select: { id: true, name: true } }),
  ]);
  const now = new Date();
  return (
    <div>
      <PageHeader
        title="Technician leave"
        description="Auto-assign skips technicians while they are on leave. Technicians can also add their own on My account. Types are listed under Unavailability types."
      />
      <Table head={["Technician", "Type", "From", "Until", "Reason", ""]} empty="No leave recorded.">
        {entries.map((e) => (
          <tr key={e.id} className={e.startsAt <= now && e.endsAt > now ? "bg-amber-50" : undefined}>
            <Td>{e.user.name}</Td>
            <Td>{e.type?.name ?? ""}</Td>
            <Td>{formatDateTime(e.startsAt)}</Td>
            <Td>{formatDateTime(e.endsAt)}</Td>
            <Td>{e.reason ?? ""}</Td>
            <Td className="text-right">
              <ConfirmButton action={deleteLeave.bind(null, e.id)} label="Remove" variant="ghost" />
            </Td>
          </tr>
        ))}
      </Table>
      <h2 id="add-leave" className="mt-8 mb-3 font-semibold">Add leave</h2>
      <ActionForm action={addLeave} submitLabel="Add" className="grid max-w-3xl gap-3 sm:grid-cols-2">
        <Field label="Technician" name="userId">
          <Select name="userId" defaultValue={technicians.some((t) => t.id === forUser) ? forUser : ""} options={technicians.map((t) => ({ value: t.id, label: t.name }))} placeholder="— choose —" />
          <FieldError name="userId" />
        </Field>
        <Field label="Type" name="typeId">
          <Select name="typeId" options={types.map((t) => ({ value: t.id, label: t.name }))} placeholder="— None —" />
          <FieldError name="typeId" />
        </Field>
        <Field label="Reason" name="reason">
          <Input name="reason" maxLength={200} />
        </Field>
        <Field label="From" name="startsAt">
          <Input name="startsAt" type="datetime-local" defaultValue={day?.startsAt} />
          <FieldError name="startsAt" />
        </Field>
        <Field label="Until" name="endsAt">
          <Input name="endsAt" type="datetime-local" defaultValue={day?.endsAt} />
          <FieldError name="endsAt" />
        </Field>
      </ActionForm>
    </div>
  );
}
