"use client";

import { useState } from "react";
import { FieldError } from "@/components/action-form";
import { RequiredMark } from "@/components/form-rules-runner";
import { UserPicker } from "@/components/user-picker";
import { Field, Input, Select, Textarea } from "@/components/ui";
import type { FieldConfig } from "@/lib/requests/form-fields";
import type { RequestOptions } from "@/lib/requests/options";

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

  return (
    <div className="space-y-4">
      {/* Laid out as the reference's form: blocks of two columns, each column a stack of fields. */}
      <div className={columns}>
        <div className="space-y-3">
          {select("requestTypeId", "Request type", options.requestType)}
          {select("statusId", "Status", options.status)}
          {select("modeId", "Mode", options.mode)}
          {select("levelId", "Level", options.level)}
        </div>
        <div className="space-y-3">
          {select("impactId", "Impact", options.impact)}
          {wrap(
            "impactDetails",
            <Field label={label("impactDetails", "Impact details")} name="impactDetails">
              <Input name="impactDetails" defaultValue={v("impactDetails")} />
              <FieldError name="impactDetails" />
            </Field>,
          )}
          {select("urgencyId", "Urgency", options.urgency)}
          {select("priorityId", "Priority", options.priority)}
          {slaOptions ? select("slaId", "SLA", slaOptions) : null}
        </div>
      </div>

      <section className="border-t border-sd-border pt-4">
        <h2 className="mb-3 text-[0.9333rem] font-medium text-sd-title">Requester details</h2>
        <div className={columns}>
          <div className="space-y-3">
            <div className="field">
              <span className="field-label block text-[0.8667rem] font-medium text-sd-muted">Requester *</span>
              <div className="field-control min-w-0">
                <UserPicker name="requesterId" initial={requester} label="Requester" requesters />
                <FieldError name="requesterId" />
              </div>
            </div>
            {wrap(
              "emailsToNotify",
              <Field label={label("emailsToNotify", "Emails to notify")} name="emailsToNotify" hint="Copied on replies. Separate addresses with commas.">
                <Input name="emailsToNotify" defaultValue={emails} />
                <FieldError name="emailsToNotify" />
              </Field>,
            )}
          </div>
          <div className="space-y-3">
            {assets ? (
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
            ) : null}
          </div>
        </div>
      </section>

      <div className="border-t border-sd-border pt-4">
        <div className={columns}>
          <div className="space-y-3">
            {select("siteId", "Site", options.site)}
            {select("groupId", "Group", options.group, {
              value: groupId,
              defaultValue: undefined,
              onChange: (e) => setGroupId(e.target.value),
            })}
            {select("technicianId", "Technician", technicians, undefined, groupId)}
          </div>
          <div className="space-y-3">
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
        </div>
      </div>

      <div className="space-y-3">
        <Field label="Subject *" name="subject">
          <Input name="subject" defaultValue={v("subject")} maxLength={250} required />
          <FieldError name="subject" />
        </Field>
        {wrap(
          "description",
          <Field label={label("description", "Description")} name="description">
            <Textarea name="description" rows={8} defaultValue={v("description")} />
            <FieldError name="description" />
          </Field>,
        )}
        {showAttachments ? (
          <Field label="Attachments" name="files" hint="Up to 10 files, 10 MB each, 25 MB in total.">
            <input id="files" name="files" type="file" multiple className="mt-1 block text-sm" />
            <FieldError name="files" />
          </Field>
        ) : null}
      </div>
    </div>
  );
}
