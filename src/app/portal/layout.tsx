import { AnnouncementBanner } from "@/components/announcement-banner";
import Link from "next/link";
import { NotificationBell } from "@/components/header-tools";
import { UserMenu } from "@/components/user-menu";
import { requireUser } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { approverIdsFor } from "@/lib/delegation";
import { unreadCount } from "@/lib/notifications";
import { parseLinks } from "@/lib/portal";
import { getSetting } from "@/lib/settings";

/** The self-service portal shell: a white bar with the links a requester needs. */
export default async function PortalLayout({ children }: LayoutProps<"/portal">) {
  const user = await requireUser();
  const [kb, portalSettings] = await Promise.all([getSetting("solutions"), getSetting("portal")]);
  const pendingApprovals = await db.approval.count({
    where: { approverId: { in: await approverIdsFor(db, user.id) }, status: "PENDING", stage: { isActive: true, request: { isDeleted: false } } },
  });
  const unread = await unreadCount(user.id);
  // The tabs the administrator left on (Admin > Self-service portal), plus their own links.
  const tabs = new Set(portalSettings.navTabs);
  const nav = [
    { href: "/portal", label: "Home" },
    ...(tabs.has("catalog") ? [{ href: "/portal/catalog", label: "Raise a request" }] : []),
    ...(tabs.has("requests") ? [{ href: "/portal/requests", label: "My requests" }] : []),
    ...(tabs.has("assets") ? [{ href: "/portal/assets", label: "My assets" }] : []),
    ...(kb.portalSearch && tabs.has("solutions") ? [{ href: "/portal/solutions", label: "Knowledge base" }] : []),
    ...(tabs.has("announcements") ? [{ href: "/portal/announcements", label: "Announcements" }] : []),
    ...(portalSettings.requesterReminders && tabs.has("reminders") ? [{ href: "/portal/reminders", label: "Reminders" }] : []),
    ...parseLinks(portalSettings.navLinks),
  ];
  const footerLinks = parseLinks(portalSettings.footerLinks);
  return (
    <div className="flex min-h-screen flex-col">
      <header className="sticky top-0 z-30 border-b border-sd-border bg-white">
        <div className="mx-auto flex min-h-14 max-w-6xl flex-wrap items-center gap-x-4 gap-y-1 px-4 py-1.5">
          <Link href="/portal" className="mr-2 text-base font-medium text-sd-title">
            SVNT Help Center
          </Link>
          <nav className="order-last flex w-full gap-0.5 overflow-x-auto text-[0.8667rem] md:order-none md:w-auto md:flex-1" aria-label="Portal">
            {nav.map((n) => (
              <Link key={n.href} href={n.href} className="whitespace-nowrap rounded px-3 py-1.5 text-slate-700 hover:bg-slate-100">
                {n.label}
              </Link>
            ))}
            {tabs.has("approvals") || pendingApprovals ? (
              <Link href="/approvals" className="whitespace-nowrap rounded px-3 py-1.5 text-slate-700 hover:bg-slate-100">
                Approvals
                {pendingApprovals ? <span className="ml-1 rounded-full bg-amber-100 px-1.5 text-xs text-amber-800">{pendingApprovals}</span> : null}
              </Link>
            ) : null}
            {user.userType === "TECHNICIAN" ? (
              <Link href="/" className="whitespace-nowrap rounded px-3 py-1.5 text-slate-500 hover:bg-slate-100">
                Technician console
              </Link>
            ) : null}
          </nav>
          <div className="ml-auto flex items-center gap-1.5 md:ml-0">
            <NotificationBell href="/portal/notifications" unread={unread} />
            <UserMenu name={user.name} email={user.email} />
          </div>
        </div>
      </header>
      <AnnouncementBanner audience="portal" />
      <main className="mx-auto w-full max-w-6xl flex-1 px-4 py-6">{children}</main>
      {portalSettings.footerText || footerLinks.length ? (
        <footer className="border-t border-sd-border bg-white">
          <div className="mx-auto flex max-w-6xl flex-wrap items-center gap-x-4 gap-y-1 px-4 py-3 text-[0.8rem] text-slate-500">
            {portalSettings.footerText ? <span>{portalSettings.footerText}</span> : null}
            {footerLinks.map((l) => (
              <Link key={l.href} href={l.href} className="text-indigo-700 hover:underline">
                {l.label}
              </Link>
            ))}
          </div>
        </footer>
      ) : null}
    </div>
  );
}
