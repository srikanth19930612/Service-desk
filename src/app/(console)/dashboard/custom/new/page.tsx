// Phase 374: a new custom dashboard, empty or copied from one the person may see.
import { redirect } from "next/navigation";
import { Button, Card, Field, Input, PageHeader } from "@/components/ui";
import { requireUser } from "@/lib/auth/session";
import { DASHBOARD_KEYS, DASHBOARDS } from "@/lib/dashboard-layout";
import { visibleDashboards } from "@/lib/dashboards/custom";
import { customKey, MAX_NAME } from "@/lib/dashboards/instances";
import { dashboardScopes } from "../../../dashboard-nodes";
import { createDashboardAction } from "../actions";

export default async function NewDashboardPage({ searchParams }: PageProps<"/dashboard/custom/new">) {
  const user = await requireUser();
  if (user.userType !== "TECHNICIAN") redirect("/dashboard");
  const sp = await searchParams;
  const scopes = dashboardScopes(user);
  const builtIn = DASHBOARD_KEYS.filter((k) => scopes[DASHBOARDS[k].module]);
  const custom = await visibleDashboards(user);
  const from = typeof sp.from === "string" ? sp.from : "";
  return (
    <div className="mx-auto max-w-2xl space-y-4">
      <PageHeader back={{ href: "/dashboard", label: "Dashboards" }} title="New dashboard" description="A dashboard of your own. Only you see it until you share it. Every widget counts only what the person looking may see." />
      <Card className="p-5">
        <form action={createDashboardAction} className="space-y-4">
          <Field label="Name" name="name" error={sp.error === "name" ? ["Give the dashboard a name."] : undefined}>
            <Input name="name" required maxLength={MAX_NAME} autoFocus />
          </Field>
          <Field label="Start from" name="from" hint="A copy takes the widgets as you see them now; you can change them after.">
            <select id="from" name="from" defaultValue={from} className="h-[2.375rem] w-full rounded-lg border border-sd-input bg-white px-2 text-sm">
              <option value="">An empty dashboard</option>
              <optgroup label="Copy of a dashboard">
                {builtIn.map((k) => (
                  <option key={k} value={k}>
                    {DASHBOARDS[k].label} dashboard
                  </option>
                ))}
              </optgroup>
              {custom.length ? (
                <optgroup label="Copy of a custom dashboard">
                  {custom.map((d) => (
                    <option key={d.id} value={customKey(d.id)}>
                      {d.mine ? d.name : `${d.name} (${d.ownerName})`}
                    </option>
                  ))}
                </optgroup>
              ) : null}
            </select>
          </Field>
          <Button type="submit">Create dashboard</Button>
        </form>
      </Card>
    </div>
  );
}
