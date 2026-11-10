import { FormScreen } from "@/components/screens";
import { requireUser } from "@/lib/auth/session";
import { loadRequestOptions } from "@/lib/requests/options";
import { defaultTaskLayout } from "@/lib/tasks/layout-store";
import { saveActivityAction } from "../actions";
import { ActivityForm } from "../activity-form";

export default async function NewActivityPage() {
  const user = await requireUser();
  const options = await loadRequestOptions();
  return (
    <FormScreen
      title="New activity"
      subtitle="Work for the team that is not part of a request, problem, change or release."
      back="/activities"
    >
      <ActivityForm
        action={saveActivityAction.bind(null, null)}
        values={{ ownerId: user.id }}
        technicians={options.technician}
        groups={options.group}
        priorities={options.priority}
        taskTypes={options.taskType}
        submitLabel="Create activity"
        cancelHref="/activities"
        showStatus={false}
        layout={await defaultTaskLayout()}
      />
    </FormScreen>
  );
}
