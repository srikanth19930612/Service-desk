import { arrangeTabs, NAV_TABS, parseNavLayout } from "@/lib/nav-tabs";
import { getSetting } from "@/lib/settings";
import Link from "next/link";
import { redirect } from "next/navigation";
import { HeaderTools, NotificationBell } from "@/components/header-tools";
import { RecentMenu } from "@/components/recent-menu";
import { UserMenu } from "@/components/user-menu";
import { db } from "@/lib/db";
import { ONLINE_WINDOW_MS } from "@/lib/presence";
import { recentFor } from "@/lib/recent";
import { can, requireUser } from "@/lib/auth/session";
import { unreadCount } from "@/lib/notifications";
import { quickCreateItems } from "@/lib/quick-create";



export default async function ConsoleLayout({ children }: LayoutProps<"/">) {
  const user = await requireUser();
  if (user.userType !== "TECHNICIAN") redirect("/portal");
  const isAdmin = user.grants.some((g) => g.module.startsWith("admin."));
  const now = new Date();
  const [unread, recent, online, navSetting, appearance, me] = await Promise.all([
    unreadCount(user.id),
    recentFor(user),
    db.user.count({ where: { userType: "TECHNICIAN", isActive: true, sessions: { some: { lastSeenAt: { gt: new Date(now.getTime() - ONLINE_WINDOW_MS) }, expiresAt: { gt: now } } } } }),
    getSetting("navigation"),
    getSetting("appearance"),
    db.user.findUnique({ where: { id: user.id }, select: { navTabs: true } }),
  ]);
  const allowed = NAV_TABS.filter((n) => !n.module || (Array.isArray(n.module) ? n.module.some((m) => can(user, m, "view")) : can(user, n.module as string, "view")));
  const layout = (appearance.allowPersonal ? parseNavLayout(me?.navTabs) : null) ?? parseNavLayout(navSetting);
  const tabs = arrangeTabs(allowed, layout);

  return (
    <div className="flex min-h-screen flex-col">
      <header className="border-b border-slate-200 bg-white">
        <div className="mx-auto flex min-h-14 max-w-7xl flex-wrap items-center gap-x-4 gap-y-1 px-4 py-2">
          <Link href="/" className="mr-auto font-semibold text-indigo-700 md:mr-0">
            SVNT Service Desk
          </Link>
          <nav className="order-last flex w-full gap-1 overflow-x-auto text-sm md:order-none md:w-auto md:flex-1" aria-label="Modules">
            {tabs.main.map((n) => (
              <Link key={n.href} href={n.href} className="rounded-md px-3 py-1.5 hover:bg-slate-100">
                {n.label}
              </Link>
            ))}
            {tabs.more.length ? (
              <details className="relative">
                <summary className="cursor-pointer list-none rounded-md px-3 py-1.5 hover:bg-slate-100">More</summary>
                <div className="absolute left-0 z-30 mt-1 min-w-40 rounded-md border border-slate-200 bg-white p-1 shadow-lg">
                  {tabs.more.map((n) => (
                    <Link key={n.href} href={n.href} className="block rounded px-3 py-1.5 hover:bg-slate-50">
                      {n.label}
                    </Link>
                  ))}
                </div>
              </details>
            ) : null}
            {isAdmin ? (
              <Link href="/admin" className="rounded-md px-3 py-1.5 hover:bg-slate-100">
                Admin
              </Link>
            ) : null}
          </nav>
          <HeaderTools createItems={quickCreateItems(user)} />
          <RecentMenu items={recent} />
          <Link href="/team" className="rounded-md px-2 py-1.5 text-sm text-slate-600 hover:bg-slate-100" aria-label={`Team, ${online} technician${online === 1 ? "" : "s"} online`}>
            <span className="mr-1 inline-block h-2 w-2 rounded-full bg-green-500" aria-hidden />
            {online}
          </Link>
          <NotificationBell href="/notifications" unread={unread} />
          <UserMenu name={user.name} email={user.email} />
        </div>
      </header>
      <main className="mx-auto w-full max-w-7xl flex-1 px-4 py-6">{children}</main>
    </div>
  );
}
