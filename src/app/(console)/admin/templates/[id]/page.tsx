import Link from "next/link";
import { notFound } from "next/navigation";
import { ActionForm, ConfirmButton, FieldError } from "@/components/action-form";
import { Checkbox, Field, Input, PageHeader, Select, Textarea } from "@/components/ui";
import { requireAdmin } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { parseDefaults, parseFieldConfig, TEMPLATE_FIELDS } from "@/lib/requests/form-fields";
import { loadRequestOptions } from "@/lib/requests/options";
import { deleteTemplate, saveTemplate } from "../actions";

export default async function TemplateEdit({ params }: PageProps<"/admin/templates/[id]">) {
  await requireAdmin("admin.templates");
  const { id } = await params;
  const isNew = id === "new";
  const [template, options] = await Promise.all([isNew ? null : db.requestTemplate.findUnique({ where: { id } }), loadRequestOptions()]);
  if (!isNew && !template) notFound();
  const defaults = parseDefaults(template?.defaults);
  const config = parseFieldConfig(template?.fieldConfig);
  const optionsFor = (source: string | null) => (source ? ((options as unknown as Record<string, { value: string; label: string }[]>)[source] ?? []) : []);

  return (
    <div>
      <Link href="/admin/templates" className="text-sm text-indigo-700 hover:underline">
        ← Request templates
      </Link>
      <PageHeader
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
        </div>
        <div className="flex flex-wrap gap-6">
          <Checkbox name="isDefault" label="Default template for this kind" defaultChecked={template?.isDefault} />
          <Checkbox name="showToRequester" label="Requesters can use it in the portal" defaultChecked={template?.showToRequester ?? true} />
          <Checkbox name="isActive" label="Active" defaultChecked={template?.isActive ?? true} />
        </div>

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
            </tbody>
          </table>
        </div>
      </ActionForm>
    </div>
  );
}
