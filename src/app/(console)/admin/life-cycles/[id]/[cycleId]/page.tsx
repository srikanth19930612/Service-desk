// Problem and asset life cycle editor: /admin/life-cycles/problem/<id> and /admin/life-cycles/asset/<id>
// ("new" for a new one). Request life cycles keep their own editor one level up.
import { notFound } from "next/navigation";
import { ActionForm, ConfirmButton, FieldError } from "@/components/action-form";
import { Card, Checkbox, Field, Input, PageHeader, Select, Table, Td, Textarea } from "@/components/ui";
import { requireAdmin } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { PROBLEM_LIFE_CYCLE_FIELDS } from "@/lib/problems/life-cycle";
import { PROBLEM_STATUS_LABEL } from "@/lib/problems/service";
import { addCycleMove, deleteCycle, removeCycleMove, saveCycle, type CycleModule } from "../../module-actions";

export default async function ModuleLifeCycleEdit({ params }: PageProps<"/admin/life-cycles/[id]/[cycleId]">) {
  const { id: moduleKey, cycleId } = await params;
  if (moduleKey !== "problem" && moduleKey !== "asset") notFound();
  const mod = moduleKey as CycleModule;
  await requireAdmin(mod === "asset" ? "admin.assets" : "admin.helpdesk");
  const isNew = cycleId === "new";
  const [problemCycle, assetCycle, states, productTypes, groups] = await Promise.all([
    mod === "problem" && !isNew ? db.problemLifeCycle.findUnique({ where: { id: cycleId }, include: { transitions: { orderBy: { sortOrder: "asc" } }, templates: { select: { name: true } } } }) : null,
    mod === "asset" && !isNew
      ? db.assetLifeCycle.findUnique({ where: { id: cycleId }, include: { transitions: { include: { fromState: { select: { name: true } }, toState: { select: { name: true } } } } } })
      : null,
    mod === "asset" ? db.assetState.findMany({ where: { isActive: true }, orderBy: [{ sortOrder: "asc" }, { name: "asc" }], select: { id: true, name: true } }) : [],
    mod === "asset" ? db.productType.findMany({ orderBy: { name: "asc" }, select: { id: true, name: true } }) : [],
    db.technicianGroup.findMany({ orderBy: { name: "asc" }, select: { id: true, name: true } }),
  ]);
  const cycle = mod === "problem" ? problemCycle : assetCycle;
  if (!isNew && !cycle) notFound();
  const back = { href: `/admin/life-cycles?module=${mod}`, label: mod === "problem" ? "Problem life cycles" : "Asset life cycles" };
  const groupName = (gid: string) => groups.find((g) => g.id === gid)?.name ?? "Removed group";
  const statusOptions =
    mod === "problem"
      ? Object.entries(PROBLEM_STATUS_LABEL).map(([value, s]) => ({ value, label: s.label }))
      : states.map((s) => ({ value: s.id, label: s.name }));
  const moves =
    mod === "problem"
      ? (problemCycle?.transitions ?? []).map((t) => ({ id: t.id, from: PROBLEM_STATUS_LABEL[t.fromStatus].label, to: PROBLEM_STATUS_LABEL[t.toStatus].label, label: t.label, needs: t.requiredFields.map((f) => PROBLEM_LIFE_CYCLE_FIELDS[f]).filter(Boolean).join(", "), who: [t.onlyAssignee ? "Assigned technician" : null, t.groupIds.length ? `Groups: ${t.groupIds.map(groupName).join(", ")}` : null].filter(Boolean).join("; ") }))
      : (assetCycle?.transitions ?? []).map((t) => ({ id: t.id, from: t.fromState.name, to: t.toState.name, label: t.label, needs: "", who: t.groupIds.length ? `Groups: ${t.groupIds.map(groupName).join(", ")}` : "" }));

  return (
    <div className="space-y-6">
      <PageHeader
        back={back}
        title={isNew ? `New ${mod} life cycle` : cycle!.name}
        actions={!isNew ? <ConfirmButton action={deleteCycle.bind(null, mod, cycleId)} label="Delete" variant="danger" confirm={`Delete this life cycle? ${mod === "problem" ? "Problems" : "Assets"} using it will move freely.`} /> : null}
      />
      <ActionForm action={saveCycle.bind(null, mod, isNew ? null : cycleId)} className="space-y-4">
        <Field label="Name" name="name">
          <Input name="name" defaultValue={cycle?.name} maxLength={80} />
          <FieldError name="name" />
        </Field>
        <Field label="Description" name="description">
          <Textarea name="description" rows={2} defaultValue={cycle?.description ?? undefined} maxLength={500} />
        </Field>
        {mod === "asset" ? (
          <fieldset className="min-w-0 rounded-md border border-slate-200 p-3">
            <legend className="px-1 text-sm font-medium text-slate-700">Applies to these product types</legend>
            <p className="mb-2 text-xs text-slate-500">Leave all unticked to apply it to every asset.</p>
            <div className="grid gap-1 sm:grid-cols-3">
              {productTypes.map((t) => (
                <label key={t.id} className="flex items-center gap-2 text-sm">
                  <input type="checkbox" name="productTypeIds" value={t.id} defaultChecked={assetCycle?.productTypeIds.includes(t.id) ?? false} />
                  {t.name}
                </label>
              ))}
            </div>
          </fieldset>
        ) : null}
        <Checkbox name="isActive" label="Active" defaultChecked={cycle?.isActive ?? true} />
      </ActionForm>

      {cycle ? (
        <>
          <section className="space-y-2">
            <h2 className="font-semibold">Allowed moves</h2>
            <p className="text-sm text-slate-500">
              From a {mod === "problem" ? "status" : "state"} that appears here, only the listed moves are allowed; the others move freely. Each move shows on the{" "}
              {mod === "problem" ? "problem as a button" : "asset's state choices"}.
            </p>
            <Table head={["From", "To", "Button", "Needs", "Who may", ""]} empty="No moves yet: add the first one below.">
              {moves.map((m) => (
                <tr key={m.id}>
                  <Td className="font-medium">{m.from}</Td>
                  <Td>→ {m.to}</Td>
                  <Td>{m.label ?? <span className="text-slate-400">{m.to}</span>}</Td>
                  <Td>{m.needs || <span className="text-slate-400">Nothing</span>}</Td>
                  <Td>{m.who || <span className="text-slate-400">Anyone who may edit</span>}</Td>
                  <Td>
                    <ConfirmButton action={removeCycleMove.bind(null, mod, cycleId, m.id)} label="Remove" variant="ghost" />
                  </Td>
                </tr>
              ))}
            </Table>
          </section>
          <Card className="p-4">
            <h2 className="mb-3 font-semibold">Add a move</h2>
            <ActionForm action={addCycleMove.bind(null, mod, cycleId)} submitLabel="Add move" className="space-y-4">
              <div className="grid gap-4 sm:grid-cols-3">
                <Field label="From" name="from">
                  <Select name="from" options={statusOptions} placeholder="— Choose —" />
                  <FieldError name="from" />
                </Field>
                <Field label="To" name="to">
                  <Select name="to" options={statusOptions} placeholder="— Choose —" />
                  <FieldError name="to" />
                </Field>
                <Field label="Button text" name="label" hint="Such as Analyse root cause. Empty: the target's name.">
                  <Input name="label" maxLength={60} />
                </Field>
              </div>
              {mod === "problem" ? (
                <fieldset className="min-w-0 rounded-md border border-slate-200 p-3">
                  <legend className="px-1 text-sm font-medium text-slate-700">Must be filled in first</legend>
                  <div className="grid gap-1 sm:grid-cols-3">
                    {Object.entries(PROBLEM_LIFE_CYCLE_FIELDS).map(([key, label]) => (
                      <label key={key} className="flex items-center gap-2 text-sm">
                        <input type="checkbox" name="requiredFields" value={key} />
                        {label}
                      </label>
                    ))}
                  </div>
                </fieldset>
              ) : null}
              <fieldset className="min-w-0 rounded-md border border-slate-200 p-3">
                <legend className="px-1 text-sm font-medium text-slate-700">Only these technician groups</legend>
                <div className="grid gap-1 sm:grid-cols-3">
                  {groups.map((g) => (
                    <label key={g.id} className="flex items-center gap-2 text-sm">
                      <input type="checkbox" name="groupIds" value={g.id} />
                      {g.name}
                    </label>
                  ))}
                </div>
              </fieldset>
              {mod === "problem" ? <Checkbox name="onlyAssignee" label="Only the assigned technician" /> : null}
            </ActionForm>
          </Card>
          {problemCycle ? (
            <p className="text-sm text-slate-500">
              {problemCycle.templates.length ? `Used by the problem templates ${problemCycle.templates.map((t) => t.name).join(", ")}.` : "No problem template uses it yet: choose it under Life cycle on a problem template."}
            </p>
          ) : null}
        </>
      ) : null}
    </div>
  );
}
