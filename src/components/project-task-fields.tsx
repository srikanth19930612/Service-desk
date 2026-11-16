// A project task's form: on the project's Tasks tab and on the task's own page. It follows the
// default task layout, with the project task's own fields standing in (see task-layout-fields),
// and takes the task module's additional fields like any task.
import { ActionForm } from "@/components/action-form";
import { FormAttachments, type FormFile } from "@/components/form-attachments";
import { TaskLayoutFields, type TaskLayoutValues } from "@/components/task-layout-fields";
import type { CustomFieldDef } from "@/lib/requests/custom-fields";
import type { TaskLayoutShape } from "@/lib/tasks/layout";

export function ProjectTaskFields({
  action,
  idp,
  values,
  members,
  milestones,
  taskOpts,
  layout,
  mode,
  submitLabel,
  defs,
  files,
}: {
  action: Parameters<typeof ActionForm>[0]["action"];
  idp: string;
  values: TaskLayoutValues | null;
  members: { value: string; label: string }[];
  milestones: { value: string; label: string }[];
  taskOpts: { priorities: { value: string; label: string }[]; taskTypes: { value: string; label: string }[]; groups: { value: string; label: string }[] };
  layout: TaskLayoutShape;
  /** The add form folds the later sections under "More details". */
  mode: "add" | "edit";
  submitLabel: string;
  /** The task module's additional fields (recordFieldDefs("TASK")). */
  defs: CustomFieldDef[];
  /** Phase 194: an existing task's files, each to tick for removal (none on the add form). */
  files?: FormFile[];
}) {
  return (
    <ActionForm action={action} submitLabel={submitLabel} className="grid gap-3 sm:grid-cols-2">
      <TaskLayoutFields
        layout={layout}
        variant="project"
        mode={mode}
        values={values ?? undefined}
        idPrefix={idp}
        technicians={members}
        milestones={milestones}
        priorities={taskOpts.priorities}
        taskTypes={taskOpts.taskTypes}
        groups={taskOpts.groups}
        defs={defs}
      />
      <FormAttachments idPrefix={idp} existing={files} className="sm:col-span-2" />
    </ActionForm>
  );
}
