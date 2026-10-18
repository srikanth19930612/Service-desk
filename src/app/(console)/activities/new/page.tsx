import Link from "next/link";
import { PageHeader } from "@/components/ui";
import { requireUser } from "@/lib/auth/session";
import { loadRequestOptions } from "@/lib/requests/options";
import { saveActivityAction } from "../actions";
import { ActivityForm } from "../activity-form";

export default async function NewActivityPage() {
  const user = await requireUser();
  const options = await loadRequestOptions();
  return (
    <div>
      <Link href="/activities" className="text-sm text-indigo-700 hover:underline">
        ← Activities
      </Link>
      <PageHeader title="New activity" description="Work for the team that is not part of a request, problem, change or release." />
      <ActivityForm
        action={saveActivityAction.bind(null, null)}
        values={{ ownerId: user.id }}
        technicians={options.technician}
        groups={options.group}
        submitLabel="Create activity"
        showStatus={false}
      />
    </div>
  );
}
