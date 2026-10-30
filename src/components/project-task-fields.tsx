// A project task's form: on the project's Tasks tab and on the task's own page. It follows the
// default task layout, with the project task's own fields standing in (see task-layout-fields).
import { ActionForm } from "@/components/action-form";
import { TaskLayoutFields, type TaskLayoutValues } from "@/components/task-layout-fields";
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
        defs={[]}
      />
    </ActionForm>
  );
}
