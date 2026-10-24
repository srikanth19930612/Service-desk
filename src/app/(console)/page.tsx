import { ChevronDown, Globe, MapPin, Plus, Settings, Users } from "lucide-react";
import Form from "next/form";
import Link from "next/link";
import { HomeTabs } from "@/components/home-tabs";
import { AutoSubmitSelect } from "@/components/screens-client";
import { ButtonLink, PageHeader } from "@/components/ui";
import { requireUser } from "@/lib/auth/session";
import { trendPeriod } from "@/lib/dashboard-data";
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
  const ctx = dashboardCtx(user, scope, settings, {
    trend: trendPeriod(sp.trend),
    filters: { ...(siteId ? { site: siteId } : {}), ...(groupId ? { group: groupId } : {}) },
  });
  // One segment of the joined Site / Group filter: an icon inside a borderless select, with a
  // caret drawn after it. The outline gives way to an indigo border for keyboard focus.
  const filterSelect =
    "h-full cursor-pointer appearance-none rounded border border-transparent bg-transparent pl-7 pr-7 text-[0.8667rem] text-sd-text focus:outline-none focus-visible:border-indigo-500";
  const caret = <ChevronDown className="pointer-events-none absolute right-2 h-3.5 w-3.5 text-slate-500" aria-hidden />;
  return (
    <div>
      <HomeTabs bleed />
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <div className="flex items-center gap-2">
          <Globe className="h-4 w-4 text-slate-500" aria-hidden />
          <h1 className="text-[1.0667rem] font-normal text-sd-title">Helpdesk Dashboard</h1>
        </div>
        <div className="ml-auto flex flex-wrap items-center gap-2">
          <Form action="/" prefetch={false} className="flex items-center gap-2" aria-label="Dashboard filter">
            <div className="inline-flex h-[2rem] divide-x divide-sd-input rounded border border-sd-input bg-white">
              <span className="relative flex items-center">
                <MapPin className="pointer-events-none absolute left-2 h-3.5 w-3.5 text-slate-500" aria-hidden />
                <AutoSubmitSelect name="site" aria-label="Site" defaultValue={siteId} className={filterSelect}>
                  <option value="">All sites</option>
                  {sites.map((x) => (
                    <option key={x.id} value={x.id}>
                      {x.name}
                    </option>
                  ))}
                </AutoSubmitSelect>
                {caret}
              </span>
              <span className="relative flex items-center">
                <Users className="pointer-events-none absolute left-2 h-3.5 w-3.5 text-slate-500" aria-hidden />
                <AutoSubmitSelect name="group" aria-label="Group" defaultValue={groupId} className={filterSelect}>
                  <option value="">All groups</option>
                  <option value="none">No group</option>
                  {groups.map((g) => (
                    <option key={g.id} value={g.id}>
                      {g.name}
                    </option>
                  ))}
                </AutoSubmitSelect>
                {caret}
              </span>
              {siteId || groupId ? (
                <Link href="/" className="flex items-center px-2.5 text-[0.8667rem] text-indigo-700 hover:underline">
                  Clear
                </Link>
              ) : null}
            </div>
            <noscript>
              <button type="submit" className="inline-flex h-[2rem] items-center rounded border border-sd-input bg-white px-2.5 text-[0.8667rem] text-sd-text hover:bg-slate-50">
                Show
              </button>
            </noscript>
          </Form>
          <Link
            href="/dashboard/customise"
            aria-label="Customise"
            title="Customise"
            className="inline-flex h-[2rem] w-[2rem] items-center justify-center rounded border border-sd-input bg-white text-slate-600 hover:bg-slate-50"
          >
            <Settings className="h-4 w-4" aria-hidden />
          </Link>
          <ButtonLink href="/requests/new">
            <Plus className="h-4 w-4" aria-hidden />
            New
          </ButtonLink>
        </div>
      </div>
      <div className="grid gap-3 lg:grid-cols-2">
        {layout.map((w) => (
          <div key={w.key} className={w.size === "full" ? "lg:col-span-2" : undefined}>
            <Widget k={w.key} ctx={ctx} />
          </div>
        ))}
      </div>
    </div>
  );
}
