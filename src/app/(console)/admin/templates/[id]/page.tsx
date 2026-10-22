import { notFound } from "next/navigation";
import { ActionForm, ConfirmButton, FieldError } from "@/components/action-form";
import { Checkbox, Field, Input, PageHeader, Select, Textarea } from "@/components/ui";
import { requireAdmin } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { ApprovalsEditor, QuestionsEditor, TaskTemplatesEditor } from "@/components/catalog-editors";
import { parseApprovalConfig, parseQuestions, parseTaskTemplates, parseVisibility } from "@/lib/requests/catalog";
import { parseDefaults, parseFieldConfig, TEMPLATE_FIELDS } from "@/lib/requests/form-fields";
import { loadRequestOptions } from "@/lib/requests/options";
import { deleteTemplate, saveTemplate } from "../actions";

export default async function TemplateEdit({ params }: PageProps<"/admin/templates/[id]">) {
  await requireAdmin("admin.templates");
  const { id } = await params;
  const isNew = id === "new";
  const [template, options, serviceCategories, userGroupRows, peopleRows, customFields, lifeCycles, orgRoles] = await Promise.all([
    isNew ? null : db.requestTemplate.findUnique({ where: { id } }),
    loadRequestOptions(),
    db.serviceCategory.findMany({ where: { isActive: true }, orderBy: [{ sortOrder: "asc" }, { name: "asc" }] }),
    db.userGroup.findMany({ orderBy: { name: "asc" } }),
    db.user.findMany({ where: { isActive: true }, orderBy: { name: "asc" }, select: { id: true, name: true, email: true }, take: 1000 }),
    db.customField.findMany({ where: { isActive: true }, orderBy: [{ sortOrder: "asc" }, { label: "asc" }] }),
    db.lifeCycle.findMany({ orderBy: { name: "asc" }, select: { id: true, name: true, isActive: true } }),
    db.orgRole.findMany({ where: { isActive: true }, orderBy: { name: "asc" }, select: { id: true, name: true } }),
  ]);
  if (!isNew && !template) notFound();
  const userGroups = userGroupRows.map((g) => ({ value: g.id, label: g.name }));
  const people = peopleRows.map((p) => ({ value: p.id, label: `${p.name} (${p.email})` }));
  const visibility = parseVisibility(template?.visibility);
  const defaults = parseDefaults(template?.defaults);
  const config = parseFieldConfig(template?.fieldConfig);
  const optionsFor = (source: string | null) => (source ? ((options as unknown as Record<string, { value: string; label: string }[]>)[source] ?? []) : []);

  return (
    <div>
      <PageHeader back={{ href: "/admin/templates", label: "Request templates" }}
        title={isNew ? "New template" : template!.name}
        actions={!isNew ? <ConfirmButton action={deleteTemplate.bind(null, id)} label="Delete" variant="danger" confirm="Delete this template?" /> : null}
      />
      <ActionForm action={saveTemplate.bind(null, isNew ? null : id)} className="max-w-5xl space-y-6">
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Name" name="name">
            <Input name="name" defaultValue={template?.name} required />
            <FieldError name="name" />
          </Field>
          <Field label="Kind" name="kind">
            <Select
              name="kind"
              options={[
                { value: "INCIDENT", label: "Incident" },
                { value: "SERVICE_REQUEST", label: "Service request" },
              ]}
              defaultValue={template?.kind ?? "INCIDENT"}
            />
          </Field>
          <Field label="Description" name="description">
            <Textarea name="description" rows={2} defaultValue={template?.description ?? undefined} />
          </Field>
          <Field label="Default subject" name="default_subject">
            <Input name="default_subject" defaultValue={defaults.subject} />
          </Field>
          <Field label="Editor field" name="editorField" hint="Requesters name someone (not a technician) who fills in more details; the request waits On Hold for their update.">
            <Select
              name="editorField"
              options={[
                { value: "off", label: "Not on the form" },
                { value: "optional", label: "On the form, optional" },
                { value: "required", label: "On the form, required" },
              ]}
              defaultValue={template?.editorField ?? "off"}
            />
          </Field>
          <Field label="Life cycle" name="lifeCycleId" hint="Limits which status changes its requests may make. None: any change.">
            <Select
              name="lifeCycleId"
              placeholder="— None —"
              options={lifeCycles.map((l) => ({ value: l.id, label: l.isActive ? l.name : `${l.name} (inactive)` }))}
              defaultValue={template?.lifeCycleId ?? ""}
            />
          </Field>
        </div>
        <div className="flex flex-wrap gap-6">
          <Checkbox name="isDefault" label="Default template for this kind" defaultChecked={template?.isDefault} />
          <Checkbox name="showToRequester" label="Requesters can use it in the portal" defaultChecked={template?.showToRequester ?? true} />
          <Checkbox name="isActive" label="Active" defaultChecked={template?.isActive ?? true} />
        </div>

        <section className="space-y-5 rounded-lg border border-slate-200 p-4">
          <h2 className="font-semibold">Service catalog</h2>
          <div className="grid gap-4 sm:grid-cols-3">
            <Field label="Service category" name="serviceCategoryId" hint="Where it appears in the portal catalog.">
              <Select
                name="serviceCategoryId"
                options={serviceCategories.map((c) => ({ value: c.id, label: c.name }))}
                placeholder="— None —"
                defaultValue={template?.serviceCategoryId ?? ""}
              />
            </Field>
            <Field label="Cost (optional)" name="cost">
              <Input name="cost" type="number" min={0} step="0.01" defaultValue={template?.cost ? String(template.cost) : ""} />
              <FieldError name="cost" />
            </Field>
            <Field label="Cost note" name="costNote">
              <Input name="costNote" defaultValue={template?.costNote ?? ""} placeholder="e.g. charged to your department" />
            </Field>
          </div>
          <div>
            <h3 className="mb-2 text-sm font-medium">Questions for the requester</h3>
            <QuestionsEditor initial={parseQuestions(template?.questions)} />
            <FieldError name="questions" />
          </div>
          <div>
            <h3 className="mb-2 text-sm font-medium">Approvals (started automatically when the request is submitted)</h3>
            <ApprovalsEditor initial={parseApprovalConfig(template?.approvalConfig)} people={people} roles={orgRoles.map((r) => ({ value: r.id, label: r.name }))} />
            <FieldError name="approvalConfig" />
          </div>
          <div>
            <h3 className="mb-2 text-sm font-medium">Tasks created automatically</h3>
            <TaskTemplatesEditor initial={parseTaskTemplates(template?.taskTemplates)} groups={options.group} technicians={options.technician} />
            <FieldError name="taskTemplates" />
          </div>
          <div>
            <h3 className="mb-1 text-sm font-medium">Who can use it in the portal</h3>
            <p className="mb-2 text-xs text-slate-500">Leave all empty for everyone. Otherwise, anyone matching any selection can use it.</p>
            <div className="grid gap-4 sm:grid-cols-3">
              {(
                [
                  ["visUserGroups", "User groups", userGroups, visibility.userGroupIds],
                  ["visSites", "Sites", options.site, visibility.siteIds],
                  ["visDepartments", "Departments", options.department, visibility.departmentIds],
                ] as const
              ).map(([name, label, opts, selected]) => (
                <label key={name} className="block text-sm">
                  <span className="text-slate-700">{label}</span>
                  <select name={name} multiple defaultValue={[...selected]} className="mt-1 block h-28 w-full rounded-md border border-slate-300 px-2 py-1">
                    {opts.map((o) => (
                      <option key={o.value} value={o.value}>
                        {o.label}
                      </option>
                    ))}
                  </select>
                </label>
              ))}
            </div>
          </div>
        </section>

        <div className="overflow-x-auto rounded-lg border border-slate-200 bg-white">
          <table className="min-w-full text-sm">
            <thead className="bg-slate-50 text-left text-xs uppercase tracking-wide text-slate-500">
              <tr>
                <th className="px-3 py-2">Field</th>
                <th className="px-3 py-2">Default value</th>
                <th className="px-3 py-2 text-center">Hide</th>
                <th className="px-3 py-2 text-center">Required</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {TEMPLATE_FIELDS.map((f) => (
                <tr key={f.key}>
                  <td className="px-3 py-2 font-medium">{f.label}</td>
                  <td className="px-3 py-1">
                    {f.source ? (
                      <select name={`default_${f.key}`} defaultValue={defaults[f.key] ?? ""} aria-label={`Default ${f.label}`} className="w-full rounded border border-slate-300 px-2 py-1">
                        <option value="">—</option>
                        {optionsFor(f.source).map((o) => (
                          <option key={o.value} value={o.value}>
                            {o.label}
                          </option>
                        ))}
                      </select>
                    ) : f.key === "description" ? (
                      <textarea name={`default_${f.key}`} defaultValue={defaults[f.key] ?? ""} rows={2} aria-label="Default description" className="w-full rounded border border-slate-300 px-2 py-1" />
                    ) : (
                      <input name={`default_${f.key}`} defaultValue={defaults[f.key] ?? ""} aria-label={`Default ${f.label}`} className="w-full rounded border border-slate-300 px-2 py-1" />
                    )}
                  </td>
                  <td className="px-3 py-1 text-center">
                    <input type="checkbox" name={`hide_${f.key}`} defaultChecked={config[f.key]?.hidden} aria-label={`Hide ${f.label}`} />
                  </td>
                  <td className="px-3 py-1 text-center">
                    <input type="checkbox" name={`req_${f.key}`} defaultChecked={config[f.key]?.required} aria-label={`${f.label} required`} />
                    <FieldError name={`req_${f.key}`} />
                  </td>
                </tr>
              ))}
              {customFields.map((f) => {
                const key = `cf.${f.key}`;
                return (
                  <tr key={key}>
                    <td className="px-3 py-2 font-medium">
                      {f.label} <span className="text-xs font-normal text-slate-500">(additional field{f.required ? ", always mandatory" : ""})</span>
                    </td>
                    <td className="px-3 py-1 text-slate-400">—</td>
                    <td className="px-3 py-1 text-center">
                      <input type="checkbox" name={`hide_${key}`} defaultChecked={config[key]?.hidden} aria-label={`Hide ${f.label}`} />
                    </td>
                    <td className="px-3 py-1 text-center">
                      <input type="checkbox" name={`req_${key}`} defaultChecked={config[key]?.required} aria-label={`${f.label} required`} />
                      <FieldError name={`req_${key}`} />
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </ActionForm>
    </div>
  );
}
