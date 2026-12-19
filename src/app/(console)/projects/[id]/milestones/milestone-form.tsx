// The reference's milestone form: title and description, schedule and actual dates, owner (a
// member of the project), status, priority, hours and projected end.
import type { ReactNode } from "react";
import { ActionForm, FieldError, FormMessages, SubmitButton } from "@/components/action-form";
import { FormAttachments, type FormFile } from "@/components/form-attachments";
import { FormFooter } from "@/components/screens";
import { ButtonLink, Field, Input, Select, Textarea } from "@/components/ui";
import { db } from "@/lib/db";
import { ownerOptions } from "@/lib/projects/member-list";
import { projectStatusOptions } from "@/lib/projects/service";

type Option = { value: string; label: string };
const day = (d?: unknown) => (d instanceof Date ? d.toISOString().slice(0, 10) : "");
const grid = "grid grid-cols-1 gap-x-8 gap-y-3 lg:grid-cols-2";

/** Members, statuses and priorities for the form (`statusId`: the milestone's own, kept when switched off). */
export async function milestoneFormLists(projectId: string, statusId?: string | null) {
  const [members, statuses, priorities] = await Promise.all([
    db.projectMember.findMany({ where: { projectId }, orderBy: { user: { name: "asc" } }, select: { isActive: true, user: { select: { id: true, name: true } } } }),
    projectStatusOptions(statusId),
    db.priority.findMany({ where: { isActive: true }, orderBy: [{ sortOrder: "asc" }, { name: "asc" }], select: { id: true, name: true } }),
  ]);
  return {
    // Phase 185: active members first; one on the bench stays offered (marked) so a milestone keeps its owner.
    members: ownerOptions(members),
    statuses,
    priorities: priorities.map((p) => ({ value: p.id, label: p.name })),
  };
}

export function MilestoneForm({
  action,
  values,
  lists,
  submitLabel,
  cancelHref,
  effortFromTasks = false,
  files,
  additional,
}: {
  /** Phase 194: an existing milestone's files, each to tick for removal (none on a new milestone). */
  files?: FormFile[];
  /** Phase 276: more inside the form, above its messages (the edit page's mark and its "Save anyway" box). */
  additional?: ReactNode;
  /** The project adds up estimated hours from the tasks (its Settings tab): the field is read-only. */
  effortFromTasks?: boolean;
  action: Parameters<typeof ActionForm>[0]["action"];
  values: Record<string, unknown>;
  lists: { members: Option[]; statuses: Option[]; priorities: Option[] };
  submitLabel: string;
  cancelHref: string;
}) {
  const v = (k: string) => (values[k] === null || values[k] === undefined ? "" : String(values[k]));
  const date = (label: string, name: string) => (
    <Field label={label} name={name}>
      <Input name={name} type="date" defaultValue={day(values[name])} />
      <FieldError name={name} />
    </Field>
  );
  return (
    <ActionForm action={action} className="sd-form space-y-6" hideSubmit hideMessages>
      <Field label="Title" name="title">
        <Input name="title" defaultValue={v("title")} maxLength={200} />
        <FieldError name="title" />
      </Field>
      <Field label="Description" name="description">
        <Textarea name="description" rows={4} defaultValue={v("description")} />
      </Field>
      <div className={grid}>
        {date("Schedule start", "startDate")}
        {date("Schedule end", "dueDate")}
        {date("Actual start", "actualStart")}
        {date("Actual end", "actualEnd")}
        <Field label="Owner" name="ownerId" hint="A member of the project.">
          <Select name="ownerId" options={lists.members} placeholder="— Nobody —" defaultValue={v("ownerId")} />
          <FieldError name="ownerId" />
        </Field>
        <Field label="Priority" name="priorityId">
          <Select name="priorityId" options={lists.priorities} placeholder="— None —" defaultValue={v("priorityId")} />
        </Field>
        <Field label="Status" name="statusId">
          <Select name="statusId" options={lists.statuses} defaultValue={v("statusId") || lists.statuses[0]?.value} />
          <FieldError name="statusId" />
        </Field>
        {effortFromTasks ? (
          <Field label="Estimated hours" name="estimatedHours" hint="Added up from the milestone's tasks, as the project's settings say.">
            <Input id="estimatedHours" type="number" readOnly defaultValue={v("estimatedHours")} />
          </Field>
        ) : (
          <Field label="Estimated hours" name="estimatedHours">
            <Input name="estimatedHours" type="number" min={0} defaultValue={v("estimatedHours")} />
            <FieldError name="estimatedHours" />
          </Field>
        )}
        {date("Projected end", "projectedEnd")}
        <Field label="Actual hours" name="actualHours">
          <Input name="actualHours" type="number" min={0} defaultValue={v("actualHours")} />
          <FieldError name="actualHours" />
        </Field>
      </div>
      <FormAttachments existing={files} />
      {additional}
      <FormMessages />
      <FormFooter>
        <SubmitButton label={submitLabel} />
        <ButtonLink href={cancelHref} variant="secondary">
          Cancel
        </ButtonLink>
      </FormFooter>
    </ActionForm>
  );
}
