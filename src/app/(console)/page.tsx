import Link from "next/link";
import { Button, ButtonLink, Field, PageHeader, Select } from "@/components/ui";
import { requireUser } from "@/lib/auth/session";
import { parseLayout } from "@/lib/dashboard-layout";
import { db } from "@/lib/db";
import { requestWhereFor } from "@/lib/requests/scope";
import { getSetting } from "@/lib/settings";
import { dashboardCtx, Widget } from "./dashboard-widgets";

export default async function HomePage({ searchParams }: PageProps<"/">) {
  const user = await requireUser();
  const base = requestWhereFor(user, "view");
  if (!base) {
    return <PageHeader title={`Welcome, ${user.name}`} description="You do not have access to requests." />;
  }
  const sp = await searchParams;
  const siteId = typeof sp.site === "string" ? sp.site : "";
  const groupId = typeof sp.group === "string" ? sp.group : "";
  const [settings, row, sites, groups] = await Promise.all([
    getSetting("requests"),
    db.user.findUnique({ where: { id: user.id }, select: { dashboardLayout: true } }),
    db.site.findMany({ orderBy: { name: "asc" }, select: { id: true, name: true } }),
    db.technicianGroup.findMany({ orderBy: { name: "asc" }, select: { id: true, name: true } }),
  ]);
  const layout = parseLayout(row?.dashboardLayout);
  // Widgets show requests in the person's scope, narrowed to one site and/or group if chosen.
  const scope = { AND: [base, ...(siteId ? [{ siteId }] : []), ...(groupId ? [{ groupId: groupId === "none" ? null : groupId }] : [])] };
  const ctx = dashboardCtx(user, scope, settings);
  return (
    <div className="space-y-5">
      <nav className="-mx-4 -mt-4 flex gap-1 overflow-x-auto border-b border-sd-border bg-white px-4 text-[13px] md:-mx-6 md:-mt-6 md:px-6" aria-label="Home sections">
        {[
          ["/", "Dashboard"],
          ["/scheduler", "Scheduler"],
          ["/tasks", "Tasks"],
          ["/reminders", "Reminders"],
          ["/team", "Team"],
        ].map(([href, label]) => (
          <Link key={href} href={href} className={`whitespace-nowrap border-b-2 px-3 py-2.5 ${href === "/" ? "border-indigo-600 font-semibold text-indigo-700" : "border-transparent text-slate-600 hover:text-slate-900"}`}>
            {label}
          </Link>
        ))}
      </nav>
      <PageHeader
        title="Helpdesk Dashboard"
        description={`Welcome, ${user.name}. Your work at a glance.`}
        actions={
          <>
            <ButtonLink href="/dashboard/customise" variant="secondary">
              Customise
            </ButtonLink>
            <ButtonLink href="/requests/new">New</ButtonLink>
          </>
        }
      />
      <form method="get" className="flex flex-wrap items-end gap-3" aria-label="Dashboard filter">
        <Field label="Site" name="site" id="dash-site">
          <Select id="dash-site" name="site" options={sites.map((s) => ({ value: s.id, label: s.name }))} placeholder="All sites" defaultValue={siteId} />
        </Field>
        <Field label="Group" name="group" id="dash-group">
          <Select id="dash-group" name="group" options={[{ value: "none", label: "No group" }, ...groups.map((g) => ({ value: g.id, label: g.name }))]} placeholder="All groups" defaultValue={groupId} />
        </Field>
        <Button type="submit" variant="secondary">
          Show
        </Button>
        {siteId || groupId ? (
          <Link href="/" className="pb-2 text-sm text-indigo-700 hover:underline">
            Clear
          </Link>
        ) : null}
      </form>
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
