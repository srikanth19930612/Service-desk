import Link from "next/link";
import { Suspense, type ReactNode } from "react";
import { AnnouncementBanner } from "@/components/announcement-banner";
import { AppRail, type RailItem } from "@/components/app-rail";
import { HeaderTools, NotificationBell } from "@/components/header-tools";
import { MenuCloser } from "@/components/menu-closer";
import { UserMenu } from "@/components/user-menu";
import type { CurrentUser } from "@/lib/auth/session";
import { pendingApprovalCount } from "@/lib/my-approvals";
import { unreadCount } from "@/lib/notifications";
import { parseLinks } from "@/lib/portal";
import { getSetting } from "@/lib/settings";

/** One rail entry when `on`, none otherwise. */
const when = (on: boolean, item: RailItem): RailItem[] => (on ? [item] : []);

/**
 * The self-service portal shell, on the console's frame: the module rail with the tabs the
 * administrator left on (Setup > Portal settings) and the white top bar. Only the rail hides
 * a switched-off tab; its pages stay reachable by their address.
 */
export async function PortalShell({ user, children }: { user: CurrentUser; children: ReactNode }) {
  const [kb, portal] = await Promise.all([getSetting("solutions"), getSetting("portal")]);
  const pending = await pendingApprovalCount(user.id);
  const unread = await unreadCount(user.id);
  const tabs = new Set(portal.navTabs);
  const main: RailItem[] = [
    { href: "/portal", label: "Home", icon: "house", exact: true },
    ...when(tabs.has("requests"), { href: "/portal/requests", label: "Requests", icon: "ticket" }),
    ...when(tabs.has("catalog"), { href: "/portal/catalog", label: "Catalog", icon: "cart", also: ["/portal/new"] }),
    ...when(kb.portalSearch && tabs.has("solutions"), { href: "/portal/solutions", label: "Solutions", icon: "book" }),
    ...when(tabs.has("assets"), { href: "/portal/assets", label: "Assets", icon: "monitor" }),
    // Shown while anything waits on the person (request approvals and CAB votes), even with the tab off.
    ...when(tabs.has("approvals") || pending > 0, { href: "/approvals", label: "Approvals", icon: "check", count: pending }),
  ];
  const more: RailItem[] = [
    ...when(tabs.has("announcements"), { href: "/portal/announcements", label: "Announcements", icon: "megaphone" }),
    ...when(portal.requesterReminders && tabs.has("reminders"), { href: "/portal/reminders", label: "Reminders", icon: "alarm" }),
    ...parseLinks(portal.navLinks).map((l): RailItem => ({ ...l, icon: "link" })),
  ];
  const footerLinks = parseLinks(portal.footerLinks);

  return (
    <div className="min-h-screen">
      <AppRail main={main} more={more} />
      <div className="flex min-h-screen flex-col pt-14 md:pl-[72px] md:pt-0">
        <header className="sticky top-14 z-30 flex h-12 items-center gap-2 border-b border-sd-border bg-white px-3 md:top-0 md:px-4">
          <Link href="/portal" className="mr-2 truncate text-base font-medium text-sd-title">
            SVNT Help Center
          </Link>
          <div className="ml-auto flex items-center gap-1.5">
            <HeaderTools createItems={[]} searchAction="/portal/search" />
            <NotificationBell href="/portal/notifications" unread={unread} />
            <UserMenu name={user.name} email={user.email} links={user.userType === "TECHNICIAN" ? [{ href: "/", label: "Technician console" }] : undefined} />
          </div>
        </header>
        <AnnouncementBanner audience="portal" viewer={user} />
        <main className="min-w-0 flex-1 p-4 md:p-6">{children}</main>
        {portal.footerText || footerLinks.length ? (
          <footer className="border-t border-sd-border bg-white px-4 py-2.5 text-[0.8rem] text-sd-muted md:px-6">
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
              {portal.footerText ? <span>{portal.footerText}</span> : null}
              {footerLinks.map((l) => (
                <Link key={l.href} href={l.href} className="text-indigo-700 hover:underline">
                  {l.label}
                </Link>
              ))}
            </div>
          </footer>
        ) : null}
      </div>
      {/* Closes the <details data-menu> drop-downs on a choice, Escape, a click outside or a navigation. */}
      <Suspense fallback={null}>
        <MenuCloser />
      </Suspense>
    </div>
  );
}
