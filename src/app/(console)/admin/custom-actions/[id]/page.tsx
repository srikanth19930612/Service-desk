import { notFound } from "next/navigation";
import { ActionForm, ConfirmButton, FieldError } from "@/components/action-form";
import { CriteriaEditor } from "@/components/criteria-editor";
import { CustomActionEditor, type EditorOptions } from "@/components/custom-action-editor";
import { Checkbox, Field, Input, PageHeader, Table, Td, Textarea } from "@/components/ui";
import { requireAdmin } from "@/lib/auth/session";
import { ACTION_KIND_LIST, ACTION_KINDS, parseAction, type ActionKind } from "@/lib/automation/actions";
import { openConfigHeaders } from "@/lib/automation/webhooks";
import { db } from "@/lib/db";
import { criteriaCustomFields } from "@/lib/requests/criteria-fields";
import { parseCriteria } from "@/lib/requests/criteria";
import { loadRequestOptions } from "@/lib/requests/options";
import { withChosenValues, withListedValues } from "@/lib/requests/criteria-chosen";
import { chosenInAction } from "@/lib/automation/action-chosen";
import { choiceLabel, listedOrChosen } from "@/lib/kept-choices";
import { formatDateTime } from "@/lib/time";
import { deleteAction, saveAction, testWebhookAction } from "../actions";

export default async function CustomActionEdit({ params, searchParams }: PageProps<"/admin/custom-actions/[id]">) {
  await requireAdmin("admin.automation");
  const { id } = await params;
  const sp = await searchParams;
  const isNew = id === "new";
  const row = isNew ? null : await db.customAction.findUnique({ where: { id } });
  if (!isNew && !row) notFound();
  const kind = (row?.kind ?? sp.kind) as ActionKind;
  if (!ACTION_KIND_LIST.includes(kind)) notFound();

  // Phase 292: what the action already names stays listed (marked) once switched off, so it shows
  // picked and a change to the same box does not drop it.
  const chosen = chosenInAction(kind, row?.config);
  const pick = { id: true, name: true, isActive: true } as const;
  const [fields, taskTemplates, checklistTemplates, users, others, calls] = await Promise.all([
    loadRequestOptions(),
    db.taskTemplate.findMany({ where: listedOrChosen({ isActive: true }, chosen.taskTemplateIds), orderBy: { name: "asc" }, select: pick }),
    db.checklistTemplate.findMany({ where: listedOrChosen({ isActive: true }, chosen.checklistTemplateIds), orderBy: { name: "asc" }, select: pick }),
    db.user.findMany({ where: listedOrChosen({ isActive: true }, chosen.userIds), orderBy: { name: "asc" }, select: pick }),
    db.customAction.findMany({
      where: listedOrChosen({ isActive: true, kind: { not: "TIMER" as const }, ...(row ? { id: { not: row.id } } : {}) }, chosen.actionIds),
      orderBy: { name: "asc" },
      select: { ...pick, kind: true },
    }),
    row?.kind === "WEBHOOK" ? db.webhookCall.findMany({ where: { actionId: row.id }, orderBy: { createdAt: "desc" }, take: 20 }) : Promise.resolve([]),
  ]);
  const options: EditorOptions = {
    fields: await withListedValues(fields, chosen.fields),
    taskTemplates: taskTemplates.map((t) => ({ value: t.id, label: choiceLabel(t.name, t.isActive) })),
    checklistTemplates: checklistTemplates.map((t) => ({ value: t.id, label: choiceLabel(t.name, t.isActive) })),
    users: users.map((u) => ({ value: u.id, label: choiceLabel(u.name, u.isActive) })),
    actions: others.map((a) => ({ value: a.id, label: choiceLabel(`${a.name} (${ACTION_KINDS[a.kind as ActionKind] ?? a.kind})`, a.isActive) })),
  };
  const parsed = row ? parseAction(row) : null;
  const stored = (parsed?.config ?? (row?.config as Record<string, unknown> | null) ?? null) as Record<string, unknown> | null;
  // Sealed header values are opened for the admin editing the action (SEC-14).
  const config = stored && kind === "WEBHOOK" ? openConfigHeaders(stored) : stored;
  const abortWhen = kind === "TIMER" ? parseCriteria(config?.abortWhen) : null;

  return (
    <div>
      <PageHeader back={{ href: `/admin/custom-actions?kind=${kind}`, label: "Custom actions" }}
        title={isNew ? `New ${ACTION_KINDS[kind].toLowerCase()}` : row!.name}
        description={`${ACTION_KINDS[kind]} action on requests.`}
        actions={
          !isNew ? (
            <div className="flex gap-2">
              {kind === "WEBHOOK" ? <ConfirmButton action={testWebhookAction.bind(null, id)} label="Send a test" confirm="Call the endpoint once with sample values?" /> : null}
              <ConfirmButton action={deleteAction.bind(null, id)} label="Delete" variant="danger" confirm="Delete this action?" />
            </div>
          ) : null
        }
      />
      <ActionForm action={saveAction.bind(null, isNew ? null : id)} className="max-w-4xl space-y-6">
        <input type="hidden" name="kind" value={kind} />
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Name" name="name">
            <Input name="name" defaultValue={row?.name} required />
            <FieldError name="name" />
          </Field>
          <Field label="Description" name="description">
            <Textarea name="description" rows={2} defaultValue={row?.description ?? undefined} />
          </Field>
        </div>
        <div>
          <h2 className="mb-2 font-medium">What it does</h2>
          <CustomActionEditor kind={kind} initial={config} options={options} />
          <FieldError name="config" />
        </div>
        {kind === "TIMER" ? (
          <div>
            <h2 className="mb-2 font-medium">Abort the timer early when the request matches</h2>
            <p className="mb-2 text-sm text-slate-500">Leave empty to let the timer run to the end.</p>
            <CriteriaEditor name="abortWhen" initial={abortWhen ?? { match: "all", conditions: [] }} options={await withChosenValues(fields, abortWhen)} customFields={await criteriaCustomFields()} />
          </div>
        ) : null}
        <Checkbox name="isActive" label="Active" defaultChecked={row?.isActive ?? true} />
      </ActionForm>

      {row?.kind === "WEBHOOK" ? (
        <section className="mt-8">
          <h2 className="mb-2 font-medium">Recent calls</h2>
          <Table head={["When", "Request", "Result", "Took"]}>
            {calls.length === 0 ? (
              <tr>
                <Td colSpan={4} className="text-slate-500">
                  No calls yet.
                </Td>
              </tr>
            ) : null}
            {calls.map((c) => (
              <tr key={c.id}>
                <Td>{formatDateTime(c.attemptedAt ?? c.createdAt)}</Td>
                <Td>{c.requestId ? "Request" : "Test"}</Td>
                <Td>{c.attemptedAt ? (c.error ? <span className="text-red-700">{c.error}</span> : <span className="text-green-700">HTTP {c.statusCode}</span>) : "Waiting"}</Td>
                <Td>{c.durationMs != null ? `${c.durationMs} ms` : "—"}</Td>
              </tr>
            ))}
          </Table>
        </section>
      ) : null}
    </div>
  );
}
