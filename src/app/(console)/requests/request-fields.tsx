"use client";

import { CheckList } from "@/components/check-list";
import { Fragment, useState } from "react";
import { customFieldsInBlock, DATE_ITEMS, DEFAULT_FORM_LAYOUT, isTextBlockKey, textBlockId, type FormItemKey, type RequesterItemKey, type TextBlockKey, type TextBlocks } from "@/lib/requests/form-layout";
import { isCustomProperty, type CustomPropertyKey } from "@/lib/custom-property";
import { CustomFieldInput, CustomFieldInputs } from "@/components/custom-field-inputs";
import type { CustomValues, FormFieldDef } from "@/lib/requests/custom-fields";
import { FieldError } from "@/components/action-form";
import { RequiredMark } from "@/components/form-rules-runner";
import { UserPicker } from "@/components/user-picker";
import { Field, Input, Select } from "@/components/ui";
import { itemFits, requesterItemLabel } from "@/lib/requests/category-choices";
import type { FieldConfig } from "@/lib/requests/form-fields";
import type { RequestOptions } from "@/lib/requests/options";
import { FileDrop } from "@/components/file-drop";
import { RichTextEditor } from "@/components/rich-text-editor";
import { editorHtml } from "@/lib/rich-text/text";

type Values = Record<string, string | string[] | null | undefined>;
/** The request's dates for the edit form: datetime-local values for the ones set by hand, text for the ones only shown. */
export type RequestDates = { createdAt: string; resolutionDueAt: string; responseDueAt: string; firstRespondedAt: string | null; completedAt: string | null };
type ItemKey = FormItemKey | RequesterItemKey | CustomPropertyKey | TextBlockKey;
type CustomDef = FormFieldDef;
/** A technicians' form layout or a requester view: sections of two columns of fields, and the words of its text blocks. */
type Layout = { sections: { title: string; left: readonly ItemKey[]; right: readonly ItemKey[] }[]; texts?: TextBlocks };

/**
 * Phase 361: a text block of the template's layout, among the fields: a heading, a note or both.
 * Plain text (React escapes it; nothing is read as markup), the note's line breaks kept. It is no
 * field: it posts nothing, and form rules have no wrapper to show or hide it by.
 */
function FormTextBlock({ heading, body }: { heading: string; body: string }) {
  return (
    <div role="note" data-text-block className="rounded-md border border-sd-border bg-sd-canvas px-3 py-2 text-[0.8667rem] leading-5 text-sd-text">
      {heading ? <h3 className="font-semibold text-sd-title">{heading}</h3> : null}
      {body ? <p className={`whitespace-pre-line break-words${heading ? " mt-1" : ""}`}>{body}</p> : null}
    </div>
  );
}

/** Two columns of fields side by side on wide screens; each column stacks its own fields. */
const columns = "grid gap-x-8 gap-y-3 lg:grid-cols-2";

/**
 * Request form fields with cascading category / sub category / item and group / technician.
 * Fields a template hides are still rendered (hidden) with their default value, so form rules
 * can show them again.
 */
export function RequestFields({
  options,
  values,
  config,
  requester,
  showAttachments,
  fileHint = "",
  assets,
  slaOptions,
  layout = DEFAULT_FORM_LAYOUT,
  additional,
  customFields,
  questions,
  afterSubject,
  audience = "console",
  requestFor,
  editor,
  fromAsset,
  readOnly = [],
  dates,
  kind,
  priorities,
}: {
  options: RequestOptions;
  values: Values;
  config: FieldConfig;
  requester: { id: string; name: string; email: string } | null;
  showAttachments: boolean;
  /** Phase 503: the file limits in words (Setup > Sign-in and file rules). */
  fileHint?: string;
  /** Assets to link to a new request (the new form only; a request's assets are linked on its page). */
  assets?: { value: string; label: string }[];
  /** Service requests, when Request settings let people pick the SLA: the SLAs to pick from. */
  slaOptions?: { value: string; label: string }[];
  /** The template's form layout (the standard form by default). */
  layout?: Layout;
  /** Anything that goes with the additional fields, shown at the start of their block. */
  additional?: React.ReactNode;
  /** The additional fields (from formFieldsFor) and their values: placed where the layout says, one by one or as the block. */
  customFields?: { fields: CustomDef[]; values?: CustomValues; idPrefix?: string };
  /** The portal: the service's questions, placed where the requester view says. */
  questions?: React.ReactNode;
  /** Shown right after the subject (the portal's solution suggestions). */
  afterSubject?: React.ReactNode;
  /** The portal: "Request for" (the people a requester may raise for) and the template's Editor field, drawn where the requester view puts them. */
  requestFor?: { people: { value: string; label: string }[] };
  editor?: { people: { value: string; label: string }[]; required: boolean };
  /** The portal: the asset the request is raised from, named where the Assets field sits. */
  fromAsset?: { id: string; name: string; tag: string };
  /** The portal words its hints for requesters. */
  audience?: "console" | "portal";
  /** Fields shown with their value but not filled in (a requester view's read-only fields). */
  readOnly?: readonly string[];
  /** The edit form: the request's dates, in the viewer's zone (text when they only show). A new request has none, so its form leaves the date fields out. */
  dates?: RequestDates;
  /** Phase 490: the request's kind: items kept for the other kind are not offered, and requesters read the item by it. */
  kind?: "INCIDENT" | "SERVICE_REQUEST";
  /** The portal (Phase 490): the priority each impact and urgency suggest, by "impactId urgencyId"; shown once both are picked. */
  priorities?: Record<string, string>;
}) {
  const portal = audience === "portal";
  const v = (k: string) => (typeof values[k] === "string" ? (values[k] as string) : "");
  const [categoryId, setCategoryId] = useState(v("categoryId"));
  const [subCategoryId, setSubCategoryId] = useState(v("subCategoryId"));
  const [groupId, setGroupId] = useState(v("groupId"));
  const [impactId, setImpactId] = useState(v("impactId"));
  const [urgencyId, setUrgencyId] = useState(v("urgencyId"));

  const hidden = (k: string) => Boolean(config[k]?.hidden);
  // Form rules can change both, so the marker is an element they can toggle.
  const label = (k: string, text: string) => (
    <>
      {text}
      <RequiredMark required={Boolean(config[k]?.required) && !hidden(k)} />
    </>
  );
  /** Every configurable field sits in a wrapper form rules can show or hide; template-hidden ones start hidden. */
  const wrap = (k: string, children: React.ReactNode) => (
    <div data-rule-field={k} hidden={hidden(k)}>
      {children}
    </div>
  );
  const subs = options.subCategory.filter((s) => s.parent === categoryId);
  const items = options.item.filter((i) => i.parent === subCategoryId && itemFits(i, kind));
  /** Phase 490: on the portal, a level the picked parent offers nothing for is not drawn (nor asked for). */
  const nothingUnder = (parent: string, stored: string, list: unknown[], key: string) => portal && Boolean(parent) && !list.length && !(parent === stored && v(key));
  const noSubs = nothingUnder(categoryId, v("categoryId"), subs, "subCategoryId");
  const noItems = noSubs || nothingUnder(subCategoryId, v("subCategoryId"), items, "itemId");
  const suggested = priorities?.[`${impactId} ${urgencyId}`];
  /** An additional field: one whose choices follow the category is drawn afresh for each, and left out where there are none. */
  const customInput = (def: CustomDef) => <CustomFieldInput key={def.key} f={def} values={customFields?.values} idPrefix={customFields?.idPrefix} category={{ id: categoryId, stored: v("categoryId") }} />;
  const technicians = groupId
    ? options.technician.filter((t) => t.groups.includes(groupId) || t.value === v("technicianId"))
    : options.technician;

  const select = (
    key: string,
    text: string,
    opts: { value: string; label: string }[],
    extra?: Partial<React.ComponentProps<"select">> & { keepUnlisted?: boolean },
    resetKey?: string,
  ) =>
    wrap(
      key,
      <Field label={label(key, text)} name={key}>
        <Select key={resetKey} name={key} options={opts} placeholder={`— Select ${text} —`} defaultValue={v(key)} {...extra} {...(readOnly.includes(key) ? { disabled: true } : {})} />
        <FieldError name={key} />
      </Field>,
    );

  const emails = Array.isArray(values.emailsToNotify) ? values.emailsToNotify.join(", ") : v("emailsToNotify");

  /** A date a technician may set (Created date, Due by date, Response due date): a datetime-local input, in the viewer's zone. Requesters only see it. */
  const dateInput = (key: "createdAt" | "resolutionDueAt" | "responseDueAt", text: string) =>
    !dates ? null : portal ? (
      <Field label={text} name={key}>
        <Input name={key} value={dates[key] || "Not set"} readOnly disabled />
      </Field>
    ) : (
      <Field label={text} name={key}>
        <Input type="datetime-local" name={key} defaultValue={dates[key]} disabled={readOnly.includes(key)} />
        <FieldError name={key} />
      </Field>
    );
  /** A date the system sets (Responded time, Completed time): shown, never filled in. */
  const dateShown = (key: "firstRespondedAt" | "completedAt", text: string, none: string) =>
    dates ? (
      <Field label={text} name={key}>
        <Input name={key} value={dates[key] ?? none} readOnly disabled />
      </Field>
    ) : null;

  const fromAssetNote = fromAsset ? (
    <p className="text-[0.8667rem] text-sd-text">
      <input type="hidden" name="fromAssetId" value={fromAsset.id} />
      Asset : {fromAsset.name} ({fromAsset.tag})
    </p>
  ) : null;
  const assetsPlaced = layout.sections.some((s) => (s.left as readonly string[]).includes("assets") || (s.right as readonly string[]).includes("assets"));

  /** One item of the form; conditional ones are null where they do not apply. */
  const item = (k: ItemKey): React.ReactNode => {
    if (isTextBlockKey(k)) {
      const block = layout.texts?.[textBlockId(k)];
      return block ? <FormTextBlock heading={block.heading} body={block.body} /> : null;
    }
    if (isCustomProperty(k)) {
      // An additional field placed on its own (one the form has, that is).
      const def = customFields?.fields.find((f) => f.key === k.slice(3));
      return def ? customInput(def) : null;
    }
    switch (k) {
      case "requestTypeId":
        return select(k, "Request type", options.requestType);
      case "statusId":
        return select(k, "Status", options.status);
      case "modeId":
        return select(k, "Mode", options.mode);
      case "levelId":
        return select(k, "Level", options.level);
      case "impactId":
        return select(k, "Impact", options.impact, priorities ? { onChange: (e) => setImpactId(e.target.value) } : undefined);
      case "impactDetails":
        return wrap(
          "impactDetails",
          <Field label={label("impactDetails", "Impact details")} name="impactDetails">
            <Input name="impactDetails" defaultValue={v("impactDetails")} disabled={readOnly.includes("impactDetails")} />
            <FieldError name="impactDetails" />
          </Field>,
        );
      case "urgencyId":
        return (
          <>
            {select(k, "Urgency", options.urgency, priorities ? { onChange: (e) => setUrgencyId(e.target.value) } : undefined)}
            {priorities ? (
              <p role="status" className="text-[0.8667rem] text-sd-muted">
                {suggested ? `Suggested priority: ${suggested}. The service desk may change it.` : null}
              </p>
            ) : null}
          </>
        );
      case "priorityId":
        return select(k, "Priority", options.priority);
      case "slaId":
        return slaOptions ? select("slaId", "SLA", slaOptions) : null;
      case "requesterId":
        return (
          <div className="field">
            <span className="field-label block text-[0.8125rem] font-semibold text-sd-text">Requester *</span>
            <div className="field-control min-w-0">
              <UserPicker name="requesterId" initial={requester} label="Requester" requesters />
              <FieldError name="requesterId" />
            </div>
          </div>
        );
      case "emailsToNotify":
        return wrap(
          "emailsToNotify",
          <Field label={label("emailsToNotify", "Emails to notify")} name="emailsToNotify" hint="Copied on replies. Separate addresses with commas.">
            <Input name="emailsToNotify" defaultValue={emails} disabled={readOnly.includes("emailsToNotify")} />
            <FieldError name="emailsToNotify" />
          </Field>,
        );
      case "requestFor":
        return requestFor ? (
          <Field label="Request for" name="onBehalfOf">
            <Select name="onBehalfOf" options={[{ value: "", label: "Myself" }, ...requestFor.people]} defaultValue="" />
            <FieldError name="onBehalfOf" />
          </Field>
        ) : null;
      case "editor":
        return editor ? (
          <Field label={editor.required ? "Editor *" : "Editor"} name="editorId" hint="Someone who fills in more details before the request goes ahead. It waits for their update.">
            <Select name="editorId" options={editor.people} placeholder="— Nobody —" defaultValue="" />
            <FieldError name="editorId" />
          </Field>
        ) : null;
      case "assets":
        return assets || fromAsset ? (
          <>
            {fromAsset ? fromAssetNote : null}
            {assets ? (
              <Field label="Assets" name="assetIds">
                <CheckList name="assetIds" label="Assets" options={assets} />
                <FieldError name="assetIds" />
              </Field>
            ) : null}
          </>
        ) : null;
      case "siteId":
        return select("siteId", "Site", options.site);
      case "groupId":
        return select("groupId", "Group", options.group, {
          value: groupId,
          defaultValue: undefined,
          onChange: (e) => setGroupId(e.target.value),
        });
      case "technicianId":
        // Phase 295: a stored choice no longer listed is kept only while the field it depends on is unchanged.
        return select("technicianId", "Technician", technicians, { keepUnlisted: groupId === v("groupId") }, groupId);
      case "categoryId":
        return select("categoryId", "Category", options.category, {
          value: categoryId,
          defaultValue: undefined,
          onChange: (e) => {
            setCategoryId(e.target.value);
            setSubCategoryId("");
          },
        });
      case "subCategoryId":
        return (
          <div hidden={noSubs}>
            {select("subCategoryId", "Sub category", subs, {
              value: subCategoryId,
              defaultValue: undefined,
              onChange: (e) => setSubCategoryId(e.target.value),
              disabled: !categoryId,
            })}
          </div>
        );
      case "itemId":
        return (
          <div hidden={noItems}>
            {select("itemId", portal ? requesterItemLabel(kind) : "Item", items, { disabled: !subCategoryId, keepUnlisted: subCategoryId === v("subCategoryId") }, subCategoryId)}
          </div>
        );
      case "subject":
        return (
          <>
            <Field label="Subject *" name="subject" hint={portal ? "A short summary, e.g. “Laptop will not charge”." : undefined}>
              <Input name="subject" defaultValue={v("subject")} maxLength={250} required />
              <FieldError name="subject" />
            </Field>
            {afterSubject}
          </>
        );
      case "description":
        return wrap(
          "description",
          <Field label={label("description", "Description")} name="description" hint={portal ? "What happened, what you expected, and anything you already tried." : undefined}>
            <RichTextEditor name="description" rows={portal ? 6 : 8} initialHtml={editorHtml(v("description"), v("descriptionHtml"))} disabled={readOnly.includes("description")} />
            <FieldError name="description" />
          </Field>,
        );
      case "attachments":
        return showAttachments ? (
          <Field label="Attachments" name="files" hint={portal ? `Screenshots or documents. ${fileHint}`.trim() : fileHint}>
            <FileDrop id="files" />
            <FieldError name="files" />
          </Field>
        ) : null;
      case "createdAt":
        return dateInput(k, "Created date");
      case "resolutionDueAt":
        return dateInput(k, "Due by date");
      case "responseDueAt":
        return dateInput(k, "Response due date");
      case "firstRespondedAt":
        return dateShown(k, "Responded time", "Not yet responded");
      case "completedAt":
        return dateShown(k, "Completed time", "Not yet completed");
      case "additional":
        return additional || customFields ? (
          <>
            {additional}
            {customFields ? <CustomFieldInputs fields={customFieldsInBlock(customFields.fields, layout)} values={customFields.values} idPrefix={customFields.idPrefix} category={{ id: categoryId, stored: v("categoryId") }} /> : null}
          </>
        ) : null;
      case "questions":
        return questions ?? null;
    }
  };
  const knownCustom = new Set((customFields?.fields ?? []).map((f) => `cf.${f.key}`));
  // Additional fields the form no longer has, text blocks without words, and the request's dates on a form for
  // a new one, are left out; an untitled section left with nothing is not drawn at all (no empty strip on the new forms).
  const present = (keys: readonly ItemKey[]) =>
    keys.filter((k) =>
      isTextBlockKey(k) ? Boolean(layout.texts && Object.hasOwn(layout.texts, textBlockId(k))) : isCustomProperty(k) ? knownCustom.has(k) : dates || !(DATE_ITEMS as readonly string[]).includes(k),
    );
  const sections = layout.sections
    .map((s) => ({ ...s, left: present(s.left), right: present(s.right) }))
    .filter((s) => s.title || s.left.length || s.right.length);
  const stack = (keys: readonly ItemKey[]) => (
    <div className={portal ? "space-y-6" : "space-y-3"}>
      {keys.map((k) => (
        <Fragment key={k}>{item(k)}</Fragment>
      ))}
    </div>
  );

  return (
    <div className={portal ? "space-y-6" : "space-y-4"}>
      {/* The asset the request is raised from, at the top when the view has no Assets field to name it by. */}
      {fromAsset && !assetsPlaced ? fromAssetNote : null}
      {/* Laid out as the reference's form: sections of two columns, each a stack of fields (the template's form layout). */}
      {sections.map((s, i) => {
        const twoColumns = s.right.length > 0;
        const body = twoColumns ? (
          <div className={columns}>
            {stack(s.left)}
            {stack(s.right)}
          </div>
        ) : (
          stack(s.left)
        );
        // Later sections with a title or two columns are set off by a rule, as the reference's are;
        // the first one only shows its title.
        if (!s.title && (i === 0 || !twoColumns)) return <Fragment key={i}>{body}</Fragment>;
        return (
          <section key={i} className={i === 0 ? undefined : "border-t border-sd-border pt-4"}>
            {s.title ? <h2 className="mb-3 text-[0.9333rem] font-medium text-sd-title">{s.title}</h2> : null}
            {body}
          </section>
        );
      })}
    </div>
  );
}
