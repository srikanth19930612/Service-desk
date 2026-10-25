import { Users } from "lucide-react";
import Link from "next/link";
import { Suspense, type ReactNode } from "react";
import { AnnouncementBanner } from "@/components/announcement-banner";
import { AppRail } from "@/components/app-rail";
import { HeaderTools, NotificationBell, SetupGear } from "@/components/header-tools";
import { MenuCloser } from "@/components/menu-closer";
import { RecentMenu } from "@/components/recent-menu";
import { UserMenu } from "@/components/user-menu";
import { availabilityFor } from "@/lib/availability";
import { can, type CurrentUser } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { arrangeTabs, NAV_TABS, parseNavLayout } from "@/lib/nav-tabs";
import { unreadCount } from "@/lib/notifications";
import { ONLINE_WINDOW_MS } from "@/lib/presence";
import { quickCreateItems } from "@/lib/quick-create";
import { recentFor } from "@/lib/recent";
import { getSetting } from "@/lib/settings";
import { resolveNav } from "@/lib/appearance";
import { instanceSettings, logoUrl } from "@/lib/instance";
import Image from "next/image";

/**
 * The technician console shell: a dark module rail on the left and a white top bar, as in
 * the reference. Pages fill the canvas to the right. The caller checks who may see it.
 */
export async function ConsoleShell({ user, children }: { user: CurrentUser; children: ReactNode }) {
  const isAdmin = user.grants.some((g) => g.module.startsWith("admin."));
  const now = new Date();
  const [unread, recent, online, navSetting, appearance, me, requestSettings] = await Promise.all([
    unreadCount(user.id),
    recentFor(user),
    db.user.count({ where: { userType: "TECHNICIAN", isActive: true, sessions: { some: { lastSeenAt: { gt: new Date(now.getTime() - ONLINE_WINDOW_MS) }, expiresAt: { gt: now } } } } }),
    getSetting("navigation"),
    getSetting("appearance"),
    db.user.findUnique({ where: { id: user.id }, select: { navTabs: true, uiNav: true, uiNavBg: true } }),
    getSetting("requests"),
  ]);
  // Quick incident (Request settings): technicians who may create requests.
  const quickIncident =
    requestSettings.quickIncident && can(user, "requests", "create")
      ? { sites: (await db.site.findMany({ where: { isActive: true }, orderBy: { name: "asc" }, select: { id: true, name: true } })).map((s) => ({ value: s.id, label: s.name })) }
      : null;
  const availability = user.userType === "TECHNICIAN" ? await availabilityFor(user.id, now) : null;
  const instance = await instanceSettings();
  const allowed = NAV_TABS.filter((n) => !n.module || (Array.isArray(n.module) ? n.module.some((m) => can(user, m, "view")) : can(user, n.module as string, "view")));
  const layout = (appearance.allowPersonal ? parseNavLayout(me?.navTabs) : null) ?? parseNavLayout(navSetting);
  const tabs = arrangeTabs(allowed, layout);
  // The module menu's shape and background (Appearance): room is left for it beside or above.
  const nav = resolveNav(me ?? null, appearance);
  const room = nav.style === "topbar" ? "md:pt-12" : nav.style === "lite" ? "md:pl-14 md:pt-0" : "md:pl-[72px] md:pt-0";

  return (
    <div className="min-h-screen">
      <AppRail main={tabs.main.map((t) => ({ href: t.href, label: t.label }))} more={tabs.more.map((t) => ({ href: t.href, label: t.label }))} variant={nav.style} tone={nav.background} />
      <div className={`flex min-h-screen flex-col pt-14 ${room}`}>
        <header className={`sticky top-14 z-30 flex h-12 items-center gap-2 border-b border-sd-border bg-white px-3 md:px-4 ${nav.style === "topbar" ? "md:top-12" : "md:top-0"}`}>
          <Link href="/" className="mr-2 flex min-w-0 items-center gap-2 truncate text-base font-medium text-sd-title">
            {instance.logo ? <Image src={logoUrl(instance.logo)} alt="" width={128} height={28} unoptimized className="h-7 w-auto max-w-[8rem] object-contain" /> : null}
            <span className="truncate">{instance.name}</span>
          </Link>
          <div className="ml-auto flex items-center gap-1.5">
            <HeaderTools createItems={quickCreateItems(user)} quickIncident={quickIncident} />
            <RecentMenu items={recent} />
            <Link
              href="/team"
              className="flex h-8 items-center gap-1 rounded px-1.5 text-[0.8667rem] text-slate-600 hover:bg-slate-100"
              aria-label={`Team, ${online} technician${online === 1 ? "" : "s"} online`}
            >
              <Users className="h-[1.2rem] w-[1.2rem]" strokeWidth={1.75} aria-hidden />
              <span className="inline-block h-2 w-2 rounded-full bg-sd-ok" aria-hidden />
              {online}
            </Link>
            <NotificationBell href="/notifications" unread={unread} />
            {isAdmin ? <SetupGear /> : null}
            <UserMenu name={user.name} email={user.email} availability={availability} />
          </div>
        </header>
        <AnnouncementBanner audience="console" viewer={user} />
        <main className="min-w-0 flex-1 p-4 md:p-6">{children}</main>
      </div>
      {/* Closes the <details data-menu> drop-downs on a choice, Escape, a click outside or a navigation. */}
      <Suspense fallback={null}>
        <MenuCloser />
      </Suspense>
    </div>
  );
}
