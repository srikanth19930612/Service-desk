import { ActionForm, ConfirmButton, FieldError } from "@/components/action-form";
import { Badge, Card, Checkbox, Field, Input, PageHeader } from "@/components/ui";
import { db } from "@/lib/db";
import { deleteStageStatus, saveStageStatus } from "./actions";

type Status = { id: string; name: string; description: string | null; color: string | null; notifyRoles: string[]; isActive: boolean; systemKey: string | null; isSystem: boolean };

type Opt = { value: string; label: string };

function StatusFields({ status, roles, noun }: { status?: Status; roles: Opt[]; noun: string }) {
  return (
    <>
      <div className="grid gap-3 sm:grid-cols-[1fr_6rem_2fr]">
        <Field label="Name" name="name">
          <Input name="name" defaultValue={status?.name} />
          <FieldError name="name" />
        </Field>
        <Field label="Colour" name="color">
          <Input name="color" type="color" defaultValue={status?.color ?? "#64748b"} className="h-10 p-1" />
        </Field>
        <Field label="Description" name="description">
          <Input name="description" defaultValue={status?.description ?? ""} />
        </Field>
      </div>
      <fieldset>
        <legend className="text-xs text-slate-500">Email these roles when a {noun} enters this status</legend>
        <div className="mt-1 flex flex-wrap gap-x-4 gap-y-1">
          {roles.map((r) => (
            <Checkbox key={r.value} name="notifyRoles" value={r.value} label={r.label} defaultChecked={status?.notifyRoles.includes(r.value)} />
          ))}
        </div>
      </fieldset>
      {status?.systemKey ? null : <Checkbox name="isActive" label="Active" defaultChecked={status ? status.isActive : true} />}
    </>
  );
}

/** Admin list of stages and their statuses, shared by changes and releases. */
export async function StageStatusAdmin({
  module,
  title,
  stages,
  roles,
}: {
  module: "CHANGE" | "RELEASE";
  title: string;
  stages: readonly { key: string; label: string }[];
  roles: Opt[];
}) {
  const statuses = await db.stageStatus.findMany({ where: { module }, orderBy: [{ sortOrder: "asc" }, { name: "asc" }] });

  return (
    <div className="space-y-6">
      <PageHeader
        title={title}
        description="Each stage has its own statuses. Built-in statuses (marked) can be renamed but not removed; the ones the system sets, such as CAB decisions, cannot be picked by hand."
      />
      {stages.map((stage) => (
        <Card key={stage.key} className="p-5">
          <h2 className="mb-3 font-semibold">{stage.label}</h2>
          <div className="space-y-3">
            {statuses
              .filter((s) => s.stage === stage.key)
              .map((s) => (
                <details key={s.id} className="rounded-md border border-slate-200 p-3">
                  <summary className="flex cursor-pointer flex-wrap items-center gap-2 text-sm">
                    <Badge color={s.color}>{s.name}</Badge>
                    {s.systemKey ? <span className="text-xs text-slate-500">built in{s.isSystem ? ", set by the system" : ""}</span> : null}
                    {/* Phase 404: a status kept for the change workflows that list it. */}
                    {s.listedOnly ? <span className="text-xs text-slate-500">only in workflows that list it{s.isSystem ? ", set by the system" : ""}</span> : null}
                    {!s.isActive ? <span className="text-xs text-slate-400">inactive</span> : null}
                    <span className="text-xs text-slate-500">{s.description}</span>
                  </summary>
                  <div className="mt-3 space-y-3">
                    <ActionForm action={saveStageStatus.bind(null, module, s.id, stage.key)} className="space-y-3">
                      <StatusFields status={s} roles={roles} noun={module === "RELEASE" ? "release" : "change"} />
                    </ActionForm>
                    {s.systemKey ? null : <ConfirmButton action={deleteStageStatus.bind(null, s.id)} label="Delete status" variant="ghost" confirm="Delete this status?" />}
                  </div>
                </details>
              ))}
            <details className="rounded-md border border-dashed border-slate-300 p-3">
              <summary className="cursor-pointer text-sm text-indigo-700">Add a status to {stage.label}</summary>
              <ActionForm action={saveStageStatus.bind(null, module, null, stage.key)} submitLabel="Add status" className="mt-3 space-y-3">
                <StatusFields roles={roles} noun={module === "RELEASE" ? "release" : "change"} />
              </ActionForm>
            </details>
          </div>
        </Card>
      ))}
    </div>
  );
}
