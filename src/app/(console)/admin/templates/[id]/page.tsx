import { notFound } from "next/navigation";
import { ActionForm, ConfirmButton, FieldError } from "@/components/action-form";
import { Checkbox, Field, Input, PageHeader, Select, Textarea } from "@/components/ui";
import { requireAdmin } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { choiceLabel, listedOrChosen } from "@/lib/kept-choices";
import { ApprovalsEditor, QuestionsEditor, TaskTemplatesEditor } from "@/components/catalog-editors";
import { parseApprovalConfig, parseQuestions, parseTaskTemplates, parseVisibility } from "@/lib/requests/catalog";
import { parseDefaults, parseFieldConfig, TEMPLATE_FIELDS } from "@/lib/requests/form-fields";
import { withParentNames } from "@/lib/requests/category-choices";
import { loadRequestOptions } from "@/lib/requests/options";
import {
  FORM_ITEMS,
  formLayoutOf,
  isTextBlockKey,
  MAX_FORM_SECTIONS,
  MAX_TEXT_BLOCKS,
  PINNED_REQUESTER_ITEMS,
  READ_ONLY_ITEMS,
  REQUESTER_ITEMS,
  REQUIRED_ITEMS,
  requesterLayoutOf,
  spareTextBlockIds,
  TEXT_BODY_MAX,
  TEXT_HEADING_MAX,
  textBlockId,
  textBlockKey,
  type TextBlocks,
} from "@/lib/requests/form-layout";
import { HELP_BODY_MAX, HELP_TITLE_MAX, helpCardOf } from "@/lib/requests/template-help";
import { deleteTemplate, saveTemplate, addDesignerFieldAction } from "../actions";
import { SortableTable } from "@/components/sortable-table";
import { NewFieldCard } from "@/components/new-field-card";

const designerInput = "rounded border border-slate-300 px-2 py-1";

/** How many rows for new text blocks each designer offers at a time (a save turns the used ones into blocks). */
const NEW_TEXT_ROWS = 2;

/**
 * Phase 361: a designer's rows for its text blocks, as [key, label] like the fields' rows: the
 * layout's own blocks, numbered as they come on the form, then the rows for new ones (none once it
 * holds MAX_TEXT_BLOCKS).
 */
function textBlockRows(layout: { sections: { left: readonly string[]; right: readonly string[] }[]; texts?: TextBlocks }): (readonly [string, string])[] {
  const own = layout.sections.flatMap((s) => [...s.left, ...s.right]).filter(isTextBlockKey);
  return [
    ...own.map((key, i) => [key, `Text block ${i + 1}`] as const),
    ...spareTextBlockIds(layout.texts, NEW_TEXT_ROWS).map((id, i) => [textBlockKey(id), `New text block ${i + 1}`] as const),
  ];
}

/**
 * Phase 361: the first cell of a text block's row: its heading and its text, and "Remove" for one
 * the layout holds. `prefix` is the designer ("f": form layout, "r": requester view); the labels
 * name the row ("Heading of Text block 1"), with "Requester" before them in the second designer,
 * as its other fields have.
 */
function TextBlockCell({ prefix, id, texts, label }: { prefix: "f" | "r"; id: string; texts: TextBlocks | undefined; label: string }) {
  const key = textBlockKey(id);
  const block = texts?.[id];
  const of = (what: string) => (prefix === "r" ? `Requester ${what.toLowerCase()} of ${label}` : `${what} of ${label}`);
  return (
    <div className="min-w-[16rem] space-y-1 py-1" data-text-block-row={key}>
      <span className="block font-medium">{label}</span>
      <input name={`${prefix}heading_${key}`} aria-label={of("Heading")} defaultValue={block?.heading ?? ""} maxLength={TEXT_HEADING_MAX} placeholder="Heading (optional)" className={`${designerInput} w-full`} />
      <FieldError name={`${prefix}heading_${key}`} />
      <textarea name={`${prefix}body_${key}`} aria-label={of("Text")} defaultValue={block?.body ?? ""} maxLength={TEXT_BODY_MAX} rows={2} placeholder="Text shown on the form" className={`${designerInput} w-full`} />
      <FieldError name={`${prefix}body_${key}`} />
      <FieldError name={`${prefix}section_${key}`} />
      {block ? (
        <label className="flex items-center gap-1.5 text-xs text-slate-600">
          <input type="checkbox" name={`${prefix}remove_${key}`} aria-label={prefix === "r" ? `Remove ${label} for requesters` : `Remove ${label}`} />
          Remove
        </label>
      ) : null}
    </div>
  );
}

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
  const [options, serviceCategories, userGroupRows, firstPeople, chosenPeople, customFields, lifeCycles, orgRoles, chosenSites, customers] = await Promise.all([
    loadRequestOptions(),
    db.serviceCategory.findMany({ where: listedOrChosen({ isActive: true }, template?.serviceCategoryId ? [template.serviceCategoryId] : []), orderBy: [{ sortOrder: "asc" }, { name: "asc" }] }),
    db.userGroup.findMany({ orderBy: { name: "asc" } }),
    db.user.findMany({ where: { isActive: true }, orderBy: { name: "asc" }, select: personPick, take: 1000 }),
    chosenUsers.length ? db.user.findMany({ where: { id: { in: chosenUsers } }, select: personPick }) : [],
    db.customField.findMany({ where: { isActive: true }, orderBy: [{ sortOrder: "asc" }, { label: "asc" }] }),
    db.lifeCycle.findMany({ orderBy: { name: "asc" }, select: { id: true, name: true, isActive: true } }),
    db.orgRole.findMany({ where: listedOrChosen({ isActive: true }, chosenRoles), orderBy: { name: "asc" }, select: { id: true, name: true, isActive: true } }),
    visibility.siteIds.length ? db.site.findMany({ where: { id: { in: visibility.siteIds }, isActive: false }, select: { id: true, name: true } }) : [],
    db.customer.findMany({ where: listedOrChosen({ isActive: true }, visibility.customerIds), orderBy: { name: "asc" }, select: { id: true, name: true, isActive: true } }),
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
  const formRows: readonly (readonly [string, string])[] = [...FORM_ITEMS, ...customRows(customFields), ...textBlockRows(layout)];
  const requesterRows: readonly (readonly [string, string])[] = [...REQUESTER_ITEMS, ...customRows(customFields.filter((f) => f.showInPortal)), ...textBlockRows(requesterLayout)];
  const helpCard = helpCardOf(template);
  const textBlocksHint = `A text block is a heading, a note or both, shown among the fields as plain text (line breaks are kept). Up to ${MAX_TEXT_BLOCKS}; to add one, fill in a "New text block" row and give it a section.`;
  // Phase 490: a default's list stands alone, so a sub category or item name used under several parents says which one it is.
  const optionsFor = (source: string | null) =>
    source === "subCategory" || source === "item" ? withParentNames(options, source) : (source ? ((options as unknown as Record<string, { value: string; label: string }[]>)[source] ?? []) : []);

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
            <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
              {(
                [
                  ["visUserGroups", "User groups", userGroups, visibility.userGroupIds],
                  ["visSites", "Sites", siteOptions, visibility.siteIds],
                  ["visDepartments", "Departments", options.department, visibility.departmentIds],
                  ["visCustomers", "Customers", customers.map((c) => ({ value: c.id, label: choiceLabel(c.name, c.isActive) })), visibility.customerIds],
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
            Hidden fields above stay hidden wherever they are placed. {textBlocksHint}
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
              const text = isTextBlockKey(key);
              return {
                key,
                label,
                cells: [
                  text ? <TextBlockCell key="ftext" prefix="f" id={textBlockId(key)} texts={layout.texts} label={label} /> : label,
                  <select key="fsection" name={`fsection_${key}`} aria-label={`Section of ${label}`} defaultValue={at ? String(at.section) : custom || text ? "" : "1"} data-group="section" className={designerInput}>
                    {custom ? <option value="">With the additional fields</option> : text && !at ? <option value="">Not on the form</option> : null}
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

        {/* Phase 361: the help card shown with the portal's new-request form for this template. */}
        <section className="space-y-3 rounded-lg border border-slate-200 p-4">
          <h2 className="font-semibold">Help card</h2>
          <p className="text-sm text-slate-600">
            Guidance for requesters, shown above the portal&apos;s form for this template under its title. They can collapse it and open it again. Plain text: line
            breaks are kept, and nothing in it is read as formatting or links. Leave both empty for no card.
          </p>
          <Field label="Help card title" name="helpTitle">
            <Input name="helpTitle" maxLength={HELP_TITLE_MAX} defaultValue={helpCard?.title ?? template?.helpTitle ?? ""} />
            <FieldError name="helpTitle" />
          </Field>
          <Field label="Help card text" name="helpBody">
            <Textarea name="helpBody" rows={5} maxLength={HELP_BODY_MAX} defaultValue={helpCard?.body ?? template?.helpBody ?? ""} />
            <FieldError name="helpBody" />
          </Field>
        </section>

        {/* The requester view: the portal's form for this template. */}
        <section className="space-y-3 rounded-lg border border-slate-200 p-4">
          <h2 className="font-semibold">Requester view</h2>
          <p className="text-sm text-slate-600">
            The form requesters fill in on the portal (when the template is shown to them): which fields they see, where, and which they may change. A read-only
            field shows the template&apos;s default and keeps it. Subject, additional fields, service questions, Request for and the Editor field are always
            on the form (the last two where they apply) and can only be moved; an asset the request is raised from is named where Assets sits. Hidden fields
            above stay hidden here too. A field ticked Mandatory must be filled in by requesters, not by technicians (an additional field needs a section of its
            own for this); one with nothing to choose from is not insisted on. {textBlocksHint}
          </p>
          <div className="grid gap-3 sm:grid-cols-3">
            {Array.from({ length: MAX_FORM_SECTIONS }, (_, i) => (
              <Field key={i} label={`Requester section ${i + 1} title`} name={`rtitle_${i + 1}`}>
                <Input name={`rtitle_${i + 1}`} maxLength={80} defaultValue={requesterLayout.sections[i]?.title ?? ""} />
              </Field>
            ))}
          </div>
          <SortableTable
            head={["Field", "Section", "Column", "Order", "Read-only", "Mandatory"]}
            rows={inLayoutOrder(requesterRows, requesterPlacement).map(([key, label]) => {
              const at = requesterPlacement.get(key);
              const custom = key.startsWith("cf.");
              const text = isTextBlockKey(key);
              return {
                key,
                label: `${label} for requesters`,
                cells: [
                  text ? <TextBlockCell key="rtext" prefix="r" id={textBlockId(key)} texts={requesterLayout.texts} label={label} /> : label,
                  <select key="rsection" name={`rsection_${key}`} aria-label={`Requester section of ${label}`} defaultValue={at ? String(at.section) : ""} data-group="section" className={designerInput}>
                    {custom ? (
                      <option value="">With the additional fields</option>
                    ) : text ? (
                      at ? null : (
                        <option value="">Not on the form</option>
                      )
                    ) : (PINNED_REQUESTER_ITEMS as readonly string[]).includes(key) ? null : (
                      <option value="">Not shown</option>
                    )}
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
                  custom || (REQUIRED_ITEMS as readonly string[]).includes(key) ? (
                    <input key="rrequired" type="checkbox" name={`rrequired_${key}`} aria-label={`${label} mandatory for requesters`} defaultChecked={(requesterLayout.required as readonly string[] | undefined)?.includes(key) ?? false} />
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
