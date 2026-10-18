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

const NAV = [
  { href: "/", label: "Home", module: null },
  { href: "/requests", label: "Requests", module: "requests" },
  { href: "/approvals", label: "Approvals", module: null },
  { href: "/activities", label: "Activities", module: null },
  { href: "/problems", label: "Problems", module: "problems" },
  { href: "/changes", label: "Changes", module: "changes" },
  { href: "/releases", label: "Releases", module: "releases" },
  { href: "/solutions", label: "Solutions", module: "solutions" },
  { href: "/assets", label: "Assets", module: "assets" },
  { href: "/cmdb", label: "CMDB", module: "assets" },
  { href: "/reports", label: "Reports", module: "reports" },
  { href: "/operations", label: "Operations", module: ["contracts", "purchases", "projects", "maintenance"] },
] as const;

export default async function ConsoleLayout({ children }: LayoutProps<"/">) {
  const user = await requireUser();
  if (user.userType !== "TECHNICIAN") redirect("/portal");
  const isAdmin = user.grants.some((g) => g.module.startsWith("admin."));
  const now = new Date();
  const [unread, recent, online] = await Promise.all([
    unreadCount(user.id),
    recentFor(user),
    db.user.count({ where: { userType: "TECHNICIAN", isActive: true, sessions: { some: { lastSeenAt: { gt: new Date(now.getTime() - ONLINE_WINDOW_MS) }, expiresAt: { gt: now } } } } }),
  ]);

  return (
    <div className="flex min-h-screen flex-col">
      <header className="border-b border-slate-200 bg-white">
        <div className="mx-auto flex min-h-14 max-w-7xl flex-wrap items-center gap-x-4 gap-y-1 px-4 py-2">
          <Link href="/" className="mr-auto font-semibold text-indigo-700 md:mr-0">
            SVNT Service Desk
          </Link>
          <nav className="order-last flex w-full gap-1 overflow-x-auto text-sm md:order-none md:w-auto md:flex-1" aria-label="Modules">
            {NAV.filter((n) => !n.module || (Array.isArray(n.module) ? n.module.some((m) => can(user, m, "view")) : can(user, n.module as string, "view"))).map((n) => (
              <Link key={n.href} href={n.href} className="rounded-md px-3 py-1.5 hover:bg-slate-100">
                {n.label}
              </Link>
            ))}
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
