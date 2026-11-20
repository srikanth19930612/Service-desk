import { notFound } from "next/navigation";
import { ActionForm, ConfirmButton, FieldError } from "@/components/action-form";
import { Checkbox, Field, Input, PageHeader, Select, Textarea } from "@/components/ui";
import { requireAdmin } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { choiceLabel, listedOrChosen } from "@/lib/kept-choices";
import { ApprovalsEditor, QuestionsEditor, TaskTemplatesEditor } from "@/components/catalog-editors";
import { parseApprovalConfig, parseQuestions, parseTaskTemplates, parseVisibility } from "@/lib/requests/catalog";
import { parseDefaults, parseFieldConfig, TEMPLATE_FIELDS } from "@/lib/requests/form-fields";
import { loadRequestOptions } from "@/lib/requests/options";
import { FORM_ITEMS, formLayoutOf, MAX_FORM_SECTIONS, PINNED_REQUESTER_ITEMS, READ_ONLY_ITEMS, REQUESTER_ITEMS, requesterLayoutOf } from "@/lib/requests/form-layout";
import { deleteTemplate, saveTemplate, addDesignerFieldAction } from "../actions";
import { SortableTable } from "@/components/sortable-table";
import { NewFieldCard } from "@/components/new-field-card";

const designerInput = "rounded border border-slate-300 px-2 py-1";

export default async function TemplateEdit({ params }: PageProps<"/admin/templates/[id]">) {
  await requireAdmin("admin.templates");
  const { id } = await params;
  const isNew = id === "new";
  const template = isNew ? null : await db.requestTemplate.findUnique({ where: { id } });
  if (!isNew && !template) notFound();
  // Phase 284/286: choices the template already holds stay listed (marked when switched off), so a
  // save keeps them: its service category, the approvers and roles of its stages, its portal sites.
  const visibility = parseVisibility(template?.visibility);
  const chosenApprovers = parseApprovalConfig(template?.approvalConfig).flatMap((s) => s.approvers);
  const chosenUsers = chosenApprovers.flatMap((a) => (a.type === "user" ? [a.userId] : []));
  const chosenRoles = chosenApprovers.flatMap((a) => (a.type === "org_role" ? [a.roleId] : []));
  const personPick = { id: true, name: true, email: true, isActive: true } as const;
  const [options, serviceCategories, userGroupRows, firstPeople, chosenPeople, customFields, lifeCycles, orgRoles, chosenSites] = await Promise.all([
    loadRequestOptions(),
    db.serviceCategory.findMany({ where: listedOrChosen({ isActive: true }, template?.serviceCategoryId ? [template.serviceCategoryId] : []), orderBy: [{ sortOrder: "asc" }, { name: "asc" }] }),
    db.userGroup.findMany({ orderBy: { name: "asc" } }),
    db.user.findMany({ where: { isActive: true }, orderBy: { name: "asc" }, select: personPick, take: 1000 }),
    chosenUsers.length ? db.user.findMany({ where: { id: { in: chosenUsers } }, select: personPick }) : [],
    db.customField.findMany({ where: { isActive: true }, orderBy: [{ sortOrder: "asc" }, { label: "asc" }] }),
    db.lifeCycle.findMany({ orderBy: { name: "asc" }, select: { id: true, name: true, isActive: true } }),
    db.orgRole.findMany({ where: listedOrChosen({ isActive: true }, chosenRoles), orderBy: { name: "asc" }, select: { id: true, name: true, isActive: true } }),
    visibility.siteIds.length ? db.site.findMany({ where: { id: { in: visibility.siteIds }, isActive: false }, select: { id: true, name: true } }) : [],
  ]);
  const userGroups = userGroupRows.map((g) => ({ value: g.id, label: g.name }));
  const people = [...new Map([...firstPeople, ...chosenPeople].map((p) => [p.id, p])).values()]
    .sort((a, b) => a.name.localeCompare(b.name))
    .map((p) => ({ value: p.id, label: choiceLabel(`${p.name} (${p.email})`, p.isActive) }));
  const siteOptions = [...options.site, ...chosenSites.map((s) => ({ value: s.id, label: choiceLabel(s.name, false) }))];
  const defaults = parseDefaults(template?.defaults);
  const config = parseFieldConfig(template?.fieldConfig);
  // Where each field sits in the form layout and in the requester view, for the designers.
  type Place = { section: number; column: string; order: number };
  const placementOf = (sections: { left: readonly string[]; right: readonly string[] }[]) =>
    new Map<string, Place>(
      sections.flatMap((s, si) => [
        ...s.left.map((k, i): [string, Place] => [k, { section: si + 1, column: "left", order: i + 1 }]),
        ...s.right.map((k, i): [string, Place] => [k, { section: si + 1, column: "right", order: i + 1 }]),
      ]),
    );
  const layout = formLayoutOf(template?.formLayout);
  const placement = placementOf(layout.sections);
  const requesterLayout = requesterLayoutOf(template?.requesterLayout);
  const requesterPlacement = placementOf(requesterLayout.sections);
  // Designer rows in the layout's order (section, then left before right, then place); fields
  // not shown last. Dragging a row renumbers the order from the top, which keeps that order.
  const inLayoutOrder = <K extends string>(items: readonly (readonly [K, string])[], at: Map<string, Place>) =>
    [...items]
      .map((item, i) => ({ item, i, p: at.get(item[0]) }))
      .sort((a, b) => (a.p ? 0 : 1) - (b.p ? 0 : 1) || (a.p && b.p ? a.p.section - b.p.section || (a.p.column === b.p.column ? 0 : a.p.column === "left" ? -1 : 1) || a.p.order - b.p.order : 0) || a.i - b.i)
      .map(({ item }) => item);
  // The additional fields as designer rows: placed on their own, or (no section) left in the block.
  const customRows = (fields: { key: string; label: string }[]): (readonly [string, string])[] => fields.map((f) => [`cf.${f.key}`, `${f.label} (additional field)`] as const);
  const formRows: readonly (readonly [string, string])[] = [...FORM_ITEMS, ...customRows(customFields)];
  const requesterRows: readonly (readonly [string, string])[] = [...REQUESTER_ITEMS, ...customRows(customFields.filter((f) => f.showInPortal))];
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
                options={serviceCategories.map((c) => ({ value: c.id, label: choiceLabel(c.name, c.isActive) }))}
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
            <ApprovalsEditor initial={parseApprovalConfig(template?.approvalConfig)} people={people} roles={orgRoles.map((r) => ({ value: r.id, label: choiceLabel(r.name, r.isActive) }))} />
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
                  ["visSites", "Sites", siteOptions, visibility.siteIds],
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
            <thead className="border-b border-sd-border text-left text-xs font-medium text-sd-muted">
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

        {/* The form designer: where each field sits on the technicians' form. */}
        <section className="space-y-3 rounded-lg border border-slate-200 p-4">
          <h2 className="font-semibold">Form layout</h2>
          <p className="text-sm text-slate-600">
            Where each field sits on the technicians&apos; form: its section, column and place. Drag a row by its handle (or use the arrow keys on it): it takes the section and column of the row it lands by. The numbers can be typed too (smaller first; equal numbers keep the standard order). A section with nothing on the right is one wide column.
            Hidden fields above stay hidden wherever they are placed.
          </p>
          <div className="grid gap-3 sm:grid-cols-3">
            {Array.from({ length: MAX_FORM_SECTIONS }, (_, i) => (
              <Field key={i} label={`Section ${i + 1} title`} name={`ftitle_${i + 1}`}>
                <Input name={`ftitle_${i + 1}`} maxLength={80} defaultValue={layout.sections[i]?.title ?? ""} />
              </Field>
            ))}
          </div>
          <SortableTable
            head={["Field", "Section", "Column", "Order"]}
            rows={inLayoutOrder(formRows, placement).map(([key, label]) => {
              const at = placement.get(key);
              const custom = key.startsWith("cf.");
              return {
                key,
                label,
                cells: [
                  label,
                  <select key="fsection" name={`fsection_${key}`} aria-label={`Section of ${label}`} defaultValue={at ? String(at.section) : custom ? "" : "1"} data-group="section" className={designerInput}>
                    {custom ? <option value="">With the additional fields</option> : null}
                    {Array.from({ length: MAX_FORM_SECTIONS }, (_, i) => (
                      <option key={i} value={String(i + 1)}>
                        Section {i + 1}
                      </option>
                    ))}
                  </select>,
                  <select key="fcolumn" name={`fcolumn_${key}`} aria-label={`Column of ${label}`} defaultValue={at?.column ?? "left"} data-group="column" className={designerInput}>
                    <option value="left">Left</option>
                    <option value="right">Right</option>
                  </select>,
                  <input key="forder" type="number" min={1} name={`forder_${key}`} aria-label={`Order of ${label}`} defaultValue={at?.order ?? ""} data-order className={`${designerInput} w-20`} />,
                ],
              };
            })}
          />
          {template?.formLayout ? <Checkbox name="resetLayout" label="Back to the standard form" /> : null}
        </section>

        {/* The requester view: the portal's form for this template. */}
        <section className="space-y-3 rounded-lg border border-slate-200 p-4">
          <h2 className="font-semibold">Requester view</h2>
          <p className="text-sm text-slate-600">
            The form requesters fill in on the portal (when the template is shown to them): which fields they see, where, and which they may change. A read-only
            field shows the template&apos;s default and keeps it. Subject, additional fields, service questions, Request for and the Editor field are always
            on the form (the last two where they apply) and can only be moved; an asset the request is raised from is named where Assets sits. Hidden fields
            above stay hidden here too.
          </p>
          <div className="grid gap-3 sm:grid-cols-3">
            {Array.from({ length: MAX_FORM_SECTIONS }, (_, i) => (
              <Field key={i} label={`Requester section ${i + 1} title`} name={`rtitle_${i + 1}`}>
                <Input name={`rtitle_${i + 1}`} maxLength={80} defaultValue={requesterLayout.sections[i]?.title ?? ""} />
              </Field>
            ))}
          </div>
          <SortableTable
            head={["Field", "Section", "Column", "Order", "Read-only"]}
            rows={inLayoutOrder(requesterRows, requesterPlacement).map(([key, label]) => {
              const at = requesterPlacement.get(key);
              const custom = key.startsWith("cf.");
              return {
                key,
                label: `${label} for requesters`,
                cells: [
                  label,
                  <select key="rsection" name={`rsection_${key}`} aria-label={`Requester section of ${label}`} defaultValue={at ? String(at.section) : ""} data-group="section" className={designerInput}>
                    {custom ? <option value="">With the additional fields</option> : (PINNED_REQUESTER_ITEMS as readonly string[]).includes(key) ? null : <option value="">Not shown</option>}
                    {Array.from({ length: MAX_FORM_SECTIONS }, (_, i) => (
                      <option key={i} value={String(i + 1)}>
                        Section {i + 1}
                      </option>
                    ))}
                  </select>,
                  <select key="rcolumn" name={`rcolumn_${key}`} aria-label={`Requester column of ${label}`} defaultValue={at?.column ?? "left"} data-group="column" className={designerInput}>
                    <option value="left">Left</option>
                    <option value="right">Right</option>
                  </select>,
                  <input key="rorder" type="number" min={1} name={`rorder_${key}`} aria-label={`Requester order of ${label}`} defaultValue={at?.order ?? ""} data-order className={`${designerInput} w-20`} />,
                  (READ_ONLY_ITEMS as readonly string[]).includes(key) ? (
                    <input type="checkbox" name={`rreadonly_${key}`} aria-label={`${label} read-only for requesters`} defaultChecked={(requesterLayout.readOnly as readonly string[]).includes(key)} />
                  ) : null,
                ],
              };
            })}
          />
          {template?.requesterLayout ? <Checkbox name="resetRequesterLayout" label="Back to the usual portal form" /> : null}
        </section>
      </ActionForm>
      <div className="mt-6 max-w-5xl">
        <NewFieldCard action={addDesignerFieldAction.bind(null, isNew ? null : id)} portalOption />
      </div>
    </div>
  );
}
