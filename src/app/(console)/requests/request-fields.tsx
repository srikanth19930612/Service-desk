"use client";

import { Fragment, useState } from "react";
import { DEFAULT_FORM_LAYOUT, type FormItemKey, type FormLayout } from "@/lib/requests/form-layout";
import { FieldError } from "@/components/action-form";
import { RequiredMark } from "@/components/form-rules-runner";
import { UserPicker } from "@/components/user-picker";
import { Field, Input, Select, Textarea } from "@/components/ui";
import type { FieldConfig } from "@/lib/requests/form-fields";
import type { RequestOptions } from "@/lib/requests/options";
import { FileDrop } from "@/components/file-drop";

type Values = Record<string, string | string[] | null | undefined>;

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
  assets,
  slaOptions,
  layout = DEFAULT_FORM_LAYOUT,
  additional,
}: {
  options: RequestOptions;
  values: Values;
  config: FieldConfig;
  requester: { id: string; name: string; email: string } | null;
  showAttachments: boolean;
  /** Assets to link to a new request (the new form only; a request's assets are linked on its page). */
  assets?: { value: string; label: string }[];
  /** Service requests, when Request settings let people pick the SLA: the SLAs to pick from. */
  slaOptions?: { value: string; label: string }[];
  /** The template's form layout (the standard form by default). */
  layout?: FormLayout;
  /** The additional fields (and anything that goes with them), placed where the layout says. */
  additional?: React.ReactNode;
}) {
  const v = (k: string) => (typeof values[k] === "string" ? (values[k] as string) : "");
  const [categoryId, setCategoryId] = useState(v("categoryId"));
  const [subCategoryId, setSubCategoryId] = useState(v("subCategoryId"));
  const [groupId, setGroupId] = useState(v("groupId"));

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
  const items = options.item.filter((i) => i.parent === subCategoryId);
  const technicians = groupId
    ? options.technician.filter((t) => t.groups.includes(groupId) || t.value === v("technicianId"))
    : options.technician;

  const select = (
    key: string,
    text: string,
    opts: { value: string; label: string }[],
    extra?: Partial<React.ComponentProps<"select">>,
    resetKey?: string,
  ) =>
    wrap(
      key,
      <Field label={label(key, text)} name={key}>
        <Select key={resetKey} name={key} options={opts} placeholder={`— Select ${text} —`} defaultValue={v(key)} {...extra} />
        <FieldError name={key} />
      </Field>,
    );

  const emails = Array.isArray(values.emailsToNotify) ? values.emailsToNotify.join(", ") : v("emailsToNotify");

  /** One item of the form; conditional ones are null where they do not apply. */
  const item = (k: FormItemKey): React.ReactNode => {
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
        return select(k, "Impact", options.impact);
      case "impactDetails":
        return wrap(
          "impactDetails",
          <Field label={label("impactDetails", "Impact details")} name="impactDetails">
            <Input name="impactDetails" defaultValue={v("impactDetails")} />
            <FieldError name="impactDetails" />
          </Field>,
        );
      case "urgencyId":
        return select(k, "Urgency", options.urgency);
      case "priorityId":
        return select(k, "Priority", options.priority);
      case "slaId":
        return slaOptions ? select("slaId", "SLA", slaOptions) : null;
      case "requesterId":
        return (
          <div className="field">
            <span className="field-label block text-[0.8667rem] font-medium text-sd-muted">Requester *</span>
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
            <Input name="emailsToNotify" defaultValue={emails} />
            <FieldError name="emailsToNotify" />
          </Field>,
        );
      case "assets":
        return assets ? (
          <Field label="Assets" name="assetIds" hint="Hold Ctrl (Cmd on a Mac) to pick several.">
            <select
              id="assetIds"
              name="assetIds"
              multiple
              size={Math.min(4, Math.max(3, assets.length))}
              className="mt-1 block w-full rounded border border-sd-input bg-white px-2 py-1 text-[0.8667rem] leading-5 text-sd-text focus:border-indigo-500 focus:outline-none focus:ring-1 focus:ring-indigo-200"
            >
              {assets.map((a) => (
                <option key={a.value} value={a.value}>
                  {a.label}
                </option>
              ))}
            </select>
            <FieldError name="assetIds" />
          </Field>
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
        return select("technicianId", "Technician", technicians, undefined, groupId);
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
        return select("subCategoryId", "Sub category", subs, {
          value: subCategoryId,
          defaultValue: undefined,
          onChange: (e) => setSubCategoryId(e.target.value),
          disabled: !categoryId,
        });
      case "itemId":
        return select("itemId", "Item", items, { disabled: !subCategoryId }, subCategoryId);
      case "subject":
        return (
          <Field label="Subject *" name="subject">
            <Input name="subject" defaultValue={v("subject")} maxLength={250} required />
            <FieldError name="subject" />
          </Field>
        );
      case "description":
        return wrap(
          "description",
          <Field label={label("description", "Description")} name="description">
            <Textarea name="description" rows={8} defaultValue={v("description")} />
            <FieldError name="description" />
          </Field>,
        );
      case "attachments":
        return showAttachments ? (
          <Field label="Attachments" name="files" hint="Up to 10 files, 10 MB each, 25 MB in total.">
            <FileDrop id="files" />
            <FieldError name="files" />
          </Field>
        ) : null;
      case "additional":
        return additional ?? null;
    }
  };
  const stack = (keys: FormItemKey[]) => (
    <div className="space-y-3">
      {keys.map((k) => (
        <Fragment key={k}>{item(k)}</Fragment>
      ))}
    </div>
  );

  return (
    <div className="space-y-4">
      {/* Laid out as the reference's form: sections of two columns, each a stack of fields (the template's form layout). */}
      {layout.sections.map((s, i) => {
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
