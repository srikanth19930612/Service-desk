import { MessageCircle } from "lucide-react";
import Link from "next/link";
import { Suspense, type ReactNode } from "react";
import { AnnouncementBanner } from "@/components/announcement-banner";
import { BrandMark } from "@/components/brand-mark";
import type { RailItem } from "@/components/app-rail";
import { HeaderTools, NotificationBell } from "@/components/header-tools";
import { MenuCloser } from "@/components/menu-closer";
import { NavProgress } from "@/components/nav-progress";
import { MultiSelectClicks } from "@/components/multi-select-clicks";
import { PortalNav } from "@/components/portal-nav";
import { UserMenu } from "@/components/user-menu";
import type { CurrentUser } from "@/lib/auth/session";
import { avatarSrc } from "@/lib/avatar";
import { customerLogoUrl, customerLookOf } from "@/lib/customers/look";
import { pendingApprovalCount } from "@/lib/my-approvals";
import { unreadCount } from "@/lib/notifications";
import { instanceSettings } from "@/lib/instance";
import { parseLinks } from "@/lib/portal";
import { showsChangesTab } from "@/lib/portal-changes";
import { showsContractsTab } from "@/lib/portal-contracts";
import { showsProjectsTab } from "@/lib/portal-projects";
import { getSetting } from "@/lib/settings";

/** One rail entry when `on`, none otherwise. */
const when = (on: boolean, item: RailItem): RailItem[] => (on ? [item] : []);

/**
 * The self-service portal shell: a light top bar (the portal's title or the desk's name with its logo, search, notifications and
 * the account menu) with the module tabs the administrator left on (Setup > Portal settings)
 * underneath, all in one row. Only the tabs hide a switched-off module; its pages stay
 * reachable by their address.
 */
export async function PortalShell({ user, children }: { user: CurrentUser; children: ReactNode }) {
  // Phase 503: a customer's people see their company's logo, when it has one.
  const [kb, portal, instance, chat, look] = await Promise.all([getSetting("solutions"), getSetting("portal"), instanceSettings(), getSetting("chat"), customerLookOf(user.id)]);
  // Phase 339: the portal's own title (Setup > Portal settings), else the instance name, beside the instance's logo.
  const title = portal.title || instance.name;
  const pending = await pendingApprovalCount(user.id);
  const unread = await unreadCount(user.id);
  const tabs = new Set(portal.navTabs);
  // Phase 364: ticked in Setup, and only for a person who may raise changes or has raised one.
  const changesTab = await showsChangesTab(user, portal.navTabs);
  // Phase 365: ticked in Setup, and only for a requester who is an active member of a project.
  const projectsTab = await showsProjectsTab(user, portal.navTabs);
  // Phase 501: ticked in Setup, and only for a person who reads all of their company's requests.
  const contractsTab = await showsContractsTab(user);
  const main: RailItem[] = [
    { href: "/portal", label: "Home", icon: "house", exact: true },
    // Phase 358: the person's own figures, off until an administrator ticks the tab.
    ...when(tabs.has("dashboard"), { href: "/portal/dashboard", label: "Dashboard", icon: "chart" }),
    ...when(tabs.has("requests"), { href: "/portal/requests", label: "Requests", icon: "ticket" }),
    ...when(tabs.has("catalog"), { href: "/portal/catalog", label: "Catalog", icon: "cart", also: ["/portal/new"] }),
    ...when(changesTab, { href: "/portal/changes", label: "Changes", icon: "repeat" }),
    ...when(projectsTab, { href: "/portal/projects", label: "Projects", icon: "briefcase" }),
    ...when(contractsTab, { href: "/portal/contracts", label: "Contracts", icon: "contract" }),
    ...when(kb.portalSearch && tabs.has("solutions"), { href: "/portal/solutions", label: "Solutions", icon: "book" }),
    ...when(tabs.has("assets"), { href: "/portal/assets", label: "Assets", icon: "monitor" }),
    // Shown while anything waits on the person (request approvals and CAB votes), even with the tab off.
    ...when(tabs.has("approvals") || pending > 0, { href: "/approvals", label: "Approvals", icon: "check", count: pending }),
    // Everything sits in the one row, extra links included: requesters never hunt under a More menu.
    ...when(tabs.has("announcements"), { href: "/portal/announcements", label: "Announcements", icon: "megaphone" }),
    ...when(portal.requesterReminders && tabs.has("reminders"), { href: "/portal/reminders", label: "Reminders", icon: "alarm" }),
    ...parseLinks(portal.navLinks).map((l): RailItem => ({ ...l, icon: "link" })),
  ];
  const footerLinks = parseLinks(portal.footerLinks);

  return (
    <div className="flex min-h-screen flex-col">
      <div className="sticky top-0 z-30 bg-sd-frame">
        <header className="flex h-16 items-center gap-3 px-3 md:px-6">
          <Link href="/portal" className="mr-2 flex min-w-0 shrink items-center gap-2.5 text-[1rem] font-extrabold tracking-[-0.015em] text-sd-title">
            <BrandMark name={title} logo={instance.logo} src={look?.logoKey ? customerLogoUrl(look.id, look.logoKey) : null} />
            <span className="truncate">{title}</span>
          </Link>
          <HeaderTools createItems={[]} searchAction="/portal/search" />
          <div className="flex shrink-0 items-center gap-1.5">
            <NotificationBell href="/portal/notifications" unread={unread} />
            <UserMenu
              name={user.name}
              email={user.email}
              picture={avatarSrc(user)}
              links={[...(user.userType === "TECHNICIAN" ? [{ href: "/", label: "Technician console" }] : []), { href: "/portal/install", label: "Install the app" }]}
            />
          </div>
        </header>
        <PortalNav items={main} />
      </div>
      <AnnouncementBanner audience="portal" viewer={user} />
      <main className="mx-auto w-full min-w-0 max-w-[90rem] flex-1 px-4 pb-8 pt-3 md:px-6">{children}</main>
      {portal.footerText || footerLinks.length || (chat.enabled && chat.placement === "footer") ? (
        <footer className="px-4 py-5 text-[0.8125rem] text-sd-muted md:px-6">
          <div className="mx-auto flex max-w-[90rem] flex-wrap items-center gap-x-4 gap-y-1">
            {portal.footerText ? <span>{portal.footerText}</span> : null}
            {footerLinks.map((l) => (
              <Link key={l.href} href={l.href} className="text-indigo-700 hover:underline">
                {l.label}
              </Link>
            ))}
            {chat.enabled && chat.placement === "footer" ? (
              <Link href="/portal/chat" className="font-semibold text-indigo-700 hover:underline">
                Chat with us
              </Link>
            ) : null}
          </div>
        </footer>
      ) : null}
      {/* Phase 345: live chat's floating button (Setup › Live chat › Docked). Phase 508: on a phone it stands at the page's end; floating, it covered a form's Cancel. */}
      {chat.enabled && chat.placement === "docked" ? (
        <Link
          href="/portal/chat"
          className="mx-auto mb-5 inline-flex items-center gap-2 sm:fixed sm:bottom-5 sm:right-5 sm:z-40 sm:mx-0 sm:mb-0 rounded-full bg-indigo-600 px-4 py-3 text-[0.875rem] font-bold text-white shadow-pop hover:bg-indigo-700"
        >
          <MessageCircle className="h-5 w-5" aria-hidden />
          Chat with us
        </Link>
      ) : null}
      {/* Closes the <details data-menu> drop-downs on a choice, Escape, a click outside or a navigation. */}
      <Suspense fallback={null}>
        <MenuCloser />
        <NavProgress />
        <MultiSelectClicks />
      </Suspense>
    </div>
  );
}
