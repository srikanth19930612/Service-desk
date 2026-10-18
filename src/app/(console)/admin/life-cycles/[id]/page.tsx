import Link from "next/link";
import { notFound } from "next/navigation";
import { ActionForm, ConfirmButton, FieldError } from "@/components/action-form";
import { Card, Checkbox, Field, Input, PageHeader, Select, Table, Td, Textarea } from "@/components/ui";
import { requireAdmin } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { LIFE_CYCLE_FIELDS, isLifeCycleField } from "@/lib/requests/life-cycle";
import { addTransition, deleteLifeCycle, removeTransition, saveLifeCycle } from "../actions";

export default async function LifeCycleEdit({ params }: PageProps<"/admin/life-cycles/[id]">) {
  await requireAdmin("admin.helpdesk");
  const { id } = await params;
  const isNew = id === "new";
  const [cycle, statuses, groups] = await Promise.all([
    isNew
      ? null
      : db.lifeCycle.findUnique({
          where: { id },
          include: {
            transitions: { include: { fromStatus: { select: { name: true, sortOrder: true } }, toStatus: { select: { name: true } } } },
            templates: { select: { id: true, name: true }, orderBy: { name: "asc" } },
          },
        }),
    db.status.findMany({ where: { isActive: true }, orderBy: [{ sortOrder: "asc" }, { name: "asc" }], select: { id: true, name: true } }),
    db.technicianGroup.findMany({ orderBy: { name: "asc" }, select: { id: true, name: true } }),
  ]);
  if (!isNew && !cycle) notFound();
  const statusOptions = statuses.map((s) => ({ value: s.id, label: s.name }));
  const groupName = (gid: string) => groups.find((g) => g.id === gid)?.name ?? "Removed group";
  const moves = [...(cycle?.transitions ?? [])].sort((a, b) => a.fromStatus.sortOrder - b.fromStatus.sortOrder || a.toStatus.name.localeCompare(b.toStatus.name));

  return (
    <div className="max-w-4xl space-y-6">
      <Link href="/admin/life-cycles" className="text-sm text-indigo-700 hover:underline">
        ← Request life cycles
      </Link>
      <PageHeader
        title={isNew ? "New life cycle" : cycle!.name}
        actions={
          !isNew ? <ConfirmButton action={deleteLifeCycle.bind(null, id)} label="Delete" variant="danger" confirm="Delete this life cycle? Templates using it will allow any status change." /> : null
        }
      />
      <ActionForm action={saveLifeCycle.bind(null, isNew ? null : id)} className="space-y-4">
        <Field label="Name" name="name">
          <Input name="name" defaultValue={cycle?.name} maxLength={80} />
          <FieldError name="name" />
        </Field>
        <Field label="Description" name="description">
          <Textarea name="description" rows={2} defaultValue={cycle?.description ?? undefined} maxLength={500} />
        </Field>
        <Checkbox name="isActive" label="Active" defaultChecked={cycle?.isActive ?? true} />
      </ActionForm>

      {cycle ? (
        <>
          <section className="space-y-2">
            <h2 className="font-semibold">Allowed moves</h2>
            <p className="text-sm text-slate-500">
              From a status that appears here, a request can only move to the statuses listed for it. Statuses that never appear move freely. Automatic changes (business rules,
              SLA and auto-close jobs) are not limited; status changes sent by email command count as the sender&apos;s own.
            </p>
            <Table head={["From", "To", "Needs", "Who may", ""]} empty="No moves yet: add the first one below.">
              {moves.map((t) => (
                <tr key={t.id}>
                  <Td className="font-medium">{t.fromStatus.name}</Td>
                  <Td>→ {t.toStatus.name}</Td>
                  <Td>
                    {t.requiredFields
                      .filter(isLifeCycleField)
                      .map((f) => LIFE_CYCLE_FIELDS[f])
                      .join(", ") || <span className="text-slate-400">Nothing</span>}
                  </Td>
                  <Td>
                    {[t.onlyAssignee ? "Assigned technician" : null, t.groupIds.length ? `Groups: ${t.groupIds.map(groupName).join(", ")}` : null].filter(Boolean).join("; ") || (
                      <span className="text-slate-400">Anyone who may edit</span>
                    )}
                  </Td>
                  <Td>
                    <ConfirmButton action={removeTransition.bind(null, cycle.id, t.id)} label="Remove" variant="ghost" />
                  </Td>
                </tr>
              ))}
            </Table>
          </section>

          <Card className="p-4">
            <h2 className="mb-3 font-semibold">Add a move</h2>
            <ActionForm action={addTransition.bind(null, cycle.id)} submitLabel="Add move" className="space-y-4">
              <div className="grid gap-4 sm:grid-cols-2">
                <Field label="From status" name="fromStatusId">
                  <Select name="fromStatusId" options={statusOptions} placeholder="— Choose —" />
                  <FieldError name="fromStatusId" />
                </Field>
                <Field label="To status" name="toStatusId">
                  <Select name="toStatusId" options={statusOptions} placeholder="— Choose —" />
                  <FieldError name="toStatusId" />
                </Field>
              </div>
              <fieldset className="min-w-0 rounded-md border border-slate-200 p-3">
                <legend className="px-1 text-sm font-medium text-slate-700">Must be filled in first</legend>
                <div className="grid gap-1 sm:grid-cols-3">
                  {Object.entries(LIFE_CYCLE_FIELDS).map(([key, label]) => (
                    <label key={key} className="flex items-center gap-2 text-sm">
                      <input type="checkbox" name="requiredFields" value={key} />
                      {label}
                    </label>
                  ))}
                </div>
              </fieldset>
              <fieldset className="min-w-0 rounded-md border border-slate-200 p-3">
                <legend className="px-1 text-sm font-medium text-slate-700">Only these technician groups</legend>
                <p className="mb-2 text-xs text-slate-500">Leave all unticked to let anyone who may edit the request make the move.</p>
                <div className="grid gap-1 sm:grid-cols-3">
                  {groups.map((g) => (
                    <label key={g.id} className="flex items-center gap-2 text-sm">
                      <input type="checkbox" name="groupIds" value={g.id} />
                      {g.name}
                    </label>
                  ))}
                </div>
              </fieldset>
              <Checkbox name="onlyAssignee" label="Only the assigned technician" />
            </ActionForm>
          </Card>

          <section className="text-sm">
            <h2 className="mb-1 font-semibold">Used by</h2>
            {cycle.templates.length ? (
              <ul className="list-inside list-disc">
                {cycle.templates.map((t) => (
                  <li key={t.id}>
                    <Link href={`/admin/templates/${t.id}`} className="text-indigo-700 hover:underline">
                      {t.name}
                    </Link>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-slate-500">No template uses it yet. Choose it under Life cycle on a request template.</p>
            )}
          </section>
        </>
      ) : null}
    </div>
  );
}
