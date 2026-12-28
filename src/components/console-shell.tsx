import { MessageCircle, Users } from "lucide-react";
import Link from "next/link";
import { Suspense, type ReactNode } from "react";
import { AnnouncementBanner } from "@/components/announcement-banner";
import { AppRail } from "@/components/app-rail";
import { HeaderTools, NotificationBell, SetupGear } from "@/components/header-tools";
import { MenuCloser } from "@/components/menu-closer";
import { NavProgress } from "@/components/nav-progress";
import { MultiSelectClicks } from "@/components/multi-select-clicks";
import { RecentMenu } from "@/components/recent-menu";
import { UserMenu } from "@/components/user-menu";
import { avatarSrc } from "@/lib/avatar";
import { availabilityFor } from "@/lib/availability";
import { can, type CurrentUser } from "@/lib/auth/session";
import { isRepresentative, representativeWhere } from "@/lib/chat/service";
import { db } from "@/lib/db";
import { pendingApprovalCount } from "@/lib/my-approvals";
import { arrangeTabs, canOpenTab, NAV_TABS, parseNavLayout } from "@/lib/nav-tabs";
import { unreadCount } from "@/lib/notifications";
import { ONLINE_WINDOW_MS } from "@/lib/presence";
import { quickCreateItems } from "@/lib/quick-create";
import { recentFor } from "@/lib/recent";
import { requestWhereFor } from "@/lib/requests/scope";
import { searchModulesFor } from "@/lib/search-modules";
import { getSetting } from "@/lib/settings";
import { resolveNav } from "@/lib/appearance";
import { opensSetup, scopeFor } from "@/lib/permissions";
import { instanceSettings } from "@/lib/instance";
import { BrandMark } from "@/components/brand-mark";

/**
 * The technician console shell: the module menu (a sidebar by default; a compact column of icons
 * or a bar along the top by choice) and a top row with search, New and the person's tools. Phase 434:
 * the two are one tinted frame, and pages lie on it as white sheets. The caller checks who may see it.
 */
export async function ConsoleShell({ user, children }: { user: CurrentUser; children: ReactNode }) {
  const isAdmin = opensSetup(user.grants);
  const now = new Date();
  const viewable = requestWhereFor(user, "view");
  const [unread, recent, online, navSetting, appearance, me, requestSettings, approvals, myOpen] = await Promise.all([
    unreadCount(user.id),
    recentFor(user),
    db.user.count({ where: { userType: "TECHNICIAN", isActive: true, sessions: { some: { lastSeenAt: { gt: new Date(now.getTime() - ONLINE_WINDOW_MS) }, expiresAt: { gt: now } } } } }),
    getSetting("navigation"),
    getSetting("appearance"),
    db.user.findUnique({ where: { id: user.id }, select: { navTabs: true, uiNav: true, uiNavBg: true } }),
    getSetting("requests"),
    pendingApprovalCount(user.id),
    // The person's open requests, counted beside Requests in the menu.
    viewable ? db.request.count({ where: { AND: [viewable, { technicianId: user.id, status: { statusType: "IN_PROGRESS" } }] } }) : 0,
  ]);
  // Quick incident (Request settings): technicians who may create requests.
  const quickIncident =
    requestSettings.quickIncident && can(user, "requests", "create")
      ? { sites: (await db.site.findMany({ where: { isActive: true }, orderBy: { name: "asc" }, select: { id: true, name: true } })).map((s) => ({ value: s.id, label: s.name })) }
      : null;
  const availability = user.userType === "TECHNICIAN" ? await availabilityFor(user.id, now) : null;
  // Phase 345: chat representatives get a Live chat button with the chats waiting for them.
  const chat = await getSetting("chat");
  const chatWaiting = chat.enabled && isRepresentative(user, chat) ? await db.chatSession.count({ where: { status: "WAITING", ...representativeWhere(user) } }) : null;
  const instance = await instanceSettings();
  const allowed = NAV_TABS.filter((n) => canOpenTab(n, (module, action, wholeDesk) => (wholeDesk ? scopeFor(user.grants, module, action) === "ALL" : can(user, module, action))));
  const layout = (appearance.allowPersonal ? parseNavLayout(me?.navTabs) : null) ?? parseNavLayout(navSetting);
  const tabs = arrangeTabs(allowed, layout);
  // The module menu's shape and background (Appearance): room is left for it beside or above.
  const nav = resolveNav(me ?? null, appearance);
  const room = nav.style === "topbar" ? "" : nav.style === "lite" ? "md:pl-[5.75rem]" : "md:pl-[16.5rem]";
  const counts: Record<string, number> = { "/approvals": approvals, "/requests": myOpen };
  const item = (t: { href: string; label: string }) => ({ href: t.href, label: t.label, ...(counts[t.href] ? { count: counts[t.href] } : {}) });
  const createItems = quickCreateItems(user);
  const cta = createItems.some((i) => i.href === "/requests/new") ? { href: "/requests/new", label: "Raise a request" } : undefined;
  const brand = (
    <Link href="/" className="flex min-w-0 items-center gap-2.5 rounded-md text-[1rem] font-extrabold tracking-[-0.015em]" title={nav.style === "lite" ? instance.name : undefined}>
      <BrandMark name={instance.name} logo={instance.logo} />
      <span className={`truncate ${nav.style === "lite" ? "md:sr-only" : ""}`}>{instance.name}</span>
    </Link>
  );

  return (
    <div className="min-h-screen">
      <AppRail main={tabs.main.map(item)} more={tabs.more.map(item)} variant={nav.style} tone={nav.background} brand={brand} cta={cta} />
      <div className={`flex min-h-screen flex-col ${room}`}>
        <header className="sticky top-0 z-30 flex h-16 items-center gap-2 bg-sd-frame pl-14 pr-3 md:px-6">
          {/* The name of the desk: on phones beside the menu button, and on wide screens when the menu has no room for it. */}
          <Link href="/" className={`mr-1 flex min-w-0 shrink items-center gap-2.5 text-[1rem] font-extrabold tracking-[-0.015em] text-sd-title ${nav.style === "sidebar" ? "md:hidden" : ""}`}>
            {nav.style === "topbar" ? <BrandMark name={instance.name} logo={instance.logo} /> : null}
            <span className="truncate">{instance.name}</span>
          </Link>
          {/* Phase 405: the modules this person may search, for the box's module picker. */}
          <HeaderTools createItems={createItems} quickIncident={quickIncident} modules={searchModulesFor(user.grants)} />
          <div className="flex shrink-0 items-center gap-1.5">
            <div className="hidden sm:block">
              <RecentMenu items={recent} />
            </div>
            <Link
              href="/team"
              className="hidden h-10 items-center gap-1.5 rounded-md px-2.5 text-[0.8125rem] font-semibold text-sd-muted hover:bg-sd-nav-hover hover:text-sd-title sm:flex"
              aria-label={`Team, ${online} technician${online === 1 ? "" : "s"} online`}
            >
              <Users className="h-[1.125rem] w-[1.125rem]" strokeWidth={1.75} aria-hidden />
              <span className="inline-block h-1.5 w-1.5 rounded-full bg-sd-ok" aria-hidden />
              <span className="tabular-nums">{online}</span>
            </Link>
            {chatWaiting !== null ? (
              <Link
                href="/chats"
                className="flex h-10 items-center gap-1.5 rounded-md px-2.5 text-[0.8125rem] font-semibold text-sd-muted hover:bg-sd-nav-hover hover:text-sd-title"
                aria-label={`Live chat, ${chatWaiting} waiting`}
              >
                <MessageCircle className="h-[1.125rem] w-[1.125rem]" strokeWidth={1.75} aria-hidden />
                <span className="tabular-nums">{chatWaiting}</span>
              </Link>
            ) : null}
            <NotificationBell href="/notifications" unread={unread} />
            {isAdmin ? <SetupGear /> : null}
            <UserMenu name={user.name} email={user.email} picture={avatarSrc(user)} availability={availability} links={[{ href: "/portal/install", label: "Install the app" }]} />
          </div>
        </header>
        {nav.style === "topbar" ? <div aria-hidden className="hidden h-[4.5rem] shrink-0 md:block" /> : null}
        <AnnouncementBanner audience="console" viewer={user} />
        <main className="min-w-0 flex-1 px-4 pb-6 pt-2 md:px-6">{children}</main>
      </div>
      {/* Closes the <details data-menu> drop-downs on a choice, Escape, a click outside or a navigation. */}
      <Suspense fallback={null}>
        <MenuCloser />
        <NavProgress />
        <MultiSelectClicks />
      </Suspense>
    </div>
  );
}
