"use client";

import { useState } from "react";
import { FieldError } from "@/components/action-form";
import { UserPicker } from "@/components/user-picker";
import { Field, Input, Select, Textarea } from "@/components/ui";
import type { FieldConfig } from "@/lib/requests/form-fields";
import type { RequestOptions } from "@/lib/requests/options";

type Values = Record<string, string | string[] | null | undefined>;

/**
 * Request form fields with cascading category / sub category / item and group / technician.
 * Hidden fields (per template) are posted as hidden inputs with their default value.
 */
export function RequestFields({
  options,
  values,
  config,
  requester,
  showAttachments,
}: {
  options: RequestOptions;
  values: Values;
  config: FieldConfig;
  requester: { id: string; name: string; email: string } | null;
  showAttachments: boolean;
}) {
  const v = (k: string) => (typeof values[k] === "string" ? (values[k] as string) : "");
  const [categoryId, setCategoryId] = useState(v("categoryId"));
  const [subCategoryId, setSubCategoryId] = useState(v("subCategoryId"));
  const [groupId, setGroupId] = useState(v("groupId"));

  const hidden = (k: string) => Boolean(config[k]?.hidden);
  const label = (k: string, text: string) => `${text}${config[k]?.required ? " *" : ""}`;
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
    hidden(key) ? (
      <input type="hidden" name={key} value={v(key)} />
    ) : (
      <Field label={label(key, text)} name={key}>
        <Select key={resetKey} name={key} options={opts} placeholder="— Select —" defaultValue={v(key)} {...extra} />
        <FieldError name={key} />
      </Field>
    );

  const emails = Array.isArray(values.emailsToNotify) ? values.emailsToNotify.join(", ") : v("emailsToNotify");

  return (
    <div className="space-y-5">
      <div className="grid gap-4 sm:grid-cols-2">
        <div>
          <span className="block text-sm font-medium text-slate-700">Requester *</span>
          <UserPicker name="requesterId" initial={requester} label="Requester" />
          <FieldError name="requesterId" />
        </div>
        {select("requestTypeId", "Request type", options.requestType)}
      </div>

      <Field label="Subject *" name="subject">
        <Input name="subject" defaultValue={v("subject")} maxLength={250} required />
        <FieldError name="subject" />
      </Field>
      {hidden("description") ? (
        <input type="hidden" name="description" value={v("description")} />
      ) : (
        <Field label={label("description", "Description")} name="description">
          <Textarea name="description" rows={6} defaultValue={v("description")} />
          <FieldError name="description" />
        </Field>
      )}

      <div className="grid gap-4 sm:grid-cols-3">
        {select("statusId", "Status", options.status)}
        {select("modeId", "Mode", options.mode)}
        {select("levelId", "Level", options.level)}
        {select("impactId", "Impact", options.impact)}
        {select("urgencyId", "Urgency", options.urgency)}
        {select("priorityId", "Priority", options.priority)}
      </div>
      {hidden("impactDetails") ? (
        <input type="hidden" name="impactDetails" value={v("impactDetails")} />
      ) : (
        <Field label={label("impactDetails", "Impact details")} name="impactDetails">
          <Input name="impactDetails" defaultValue={v("impactDetails")} />
          <FieldError name="impactDetails" />
        </Field>
      )}

      <div className="grid gap-4 sm:grid-cols-3">
        {select("siteId", "Site", options.site)}
        {select("groupId", "Group", options.group, {
          value: groupId,
          defaultValue: undefined,
          onChange: (e) => setGroupId(e.target.value),
        })}
        {select("technicianId", "Technician", technicians, undefined, groupId)}
      </div>

      <div className="grid gap-4 sm:grid-cols-3">
        {select("categoryId", "Category", options.category, {
          value: categoryId,
          defaultValue: undefined,
          onChange: (e) => {
            setCategoryId(e.target.value);
            setSubCategoryId("");
          },
        })}
        {select("subCategoryId", "Sub category", subs, {
          value: subCategoryId,
          defaultValue: undefined,
          onChange: (e) => setSubCategoryId(e.target.value),
          disabled: !categoryId,
        })}
        {select("itemId", "Item", items, { disabled: !subCategoryId }, subCategoryId)}
      </div>

      {hidden("emailsToNotify") ? (
        <input type="hidden" name="emailsToNotify" value={emails} />
      ) : (
        <Field label={label("emailsToNotify", "Emails to notify")} name="emailsToNotify" hint="Copied on replies. Separate addresses with commas.">
          <Input name="emailsToNotify" defaultValue={emails} />
          <FieldError name="emailsToNotify" />
        </Field>
      )}

      {showAttachments ? (
        <Field label="Attachments" name="files" hint="Up to 10 files, 10 MB each, 25 MB in total.">
          <input id="files" name="files" type="file" multiple className="mt-1 block text-sm" />
          <FieldError name="files" />
        </Field>
      ) : null}
    </div>
  );
}
