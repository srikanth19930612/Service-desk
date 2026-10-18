import { ButtonLink, PageHeader } from "@/components/ui";
import { requireUser } from "@/lib/auth/session";
import { parseLayout } from "@/lib/dashboard-layout";
import { db } from "@/lib/db";
import { requestWhereFor } from "@/lib/requests/scope";
import { getSetting } from "@/lib/settings";
import { dashboardCtx, Widget } from "./dashboard-widgets";

export default async function HomePage() {
  const user = await requireUser();
  const scope = requestWhereFor(user, "view");
  if (!scope) {
    return <PageHeader title={`Welcome, ${user.name}`} description="You do not have access to requests." />;
  }
  const [settings, row] = await Promise.all([getSetting("requests"), db.user.findUnique({ where: { id: user.id }, select: { dashboardLayout: true } })]);
  const layout = parseLayout(row?.dashboardLayout);
  const ctx = dashboardCtx(user, scope, settings);
  return (
    <div className="space-y-6">
      <PageHeader
        title={`Welcome, ${user.name}`}
        description="Your work at a glance."
        actions={
          <ButtonLink href="/dashboard/customise" variant="secondary">
            Customise
          </ButtonLink>
        }
      />
      <div className="grid gap-6 lg:grid-cols-2">
        {layout.map((w) => (
          <div key={w.key} className={w.size === "full" ? "lg:col-span-2" : undefined}>
            <Widget k={w.key} ctx={ctx} />
          </div>
        ))}
      </div>
    </div>
  );
}
