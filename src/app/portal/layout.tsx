import Link from "next/link";
import { NotificationBell } from "@/components/header-tools";
import { UserMenu } from "@/components/user-menu";
import { requireUser } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { approverIdsFor } from "@/lib/delegation";
import { unreadCount } from "@/lib/notifications";
import { getSetting } from "@/lib/settings";

export default async function PortalLayout({ children }: LayoutProps<"/portal">) {
  const user = await requireUser();
  const [kb, portalSettings] = await Promise.all([getSetting("solutions"), getSetting("portal")]);
  const pendingApprovals = await db.approval.count({
    where: { approverId: { in: await approverIdsFor(db, user.id) }, status: "PENDING", stage: { isActive: true, request: { isDeleted: false } } },
  });
  const unread = await unreadCount(user.id);
  const nav = [
    { href: "/portal", label: "Home" },
    { href: "/portal/catalog", label: "Raise a request" },
    { href: "/portal/requests", label: "My requests" },
    { href: "/portal/assets", label: "My assets" },
    ...(kb.portalSearch ? [{ href: "/portal/solutions", label: "Knowledge base" }] : []),
    { href: "/portal/announcements", label: "Announcements" },
    ...(portalSettings.requesterReminders ? [{ href: "/portal/reminders", label: "Reminders" }] : []),
  ];
  return (
    <div className="flex min-h-screen flex-col">
      <header className="border-b border-slate-200 bg-white">
        <div className="mx-auto flex min-h-14 max-w-5xl flex-wrap items-center gap-x-6 gap-y-2 px-4 py-2">
          <Link href="/portal" className="font-semibold text-indigo-700">
            SVNT Help Center
          </Link>
          <nav className="flex flex-1 flex-wrap gap-1 text-sm" aria-label="Portal">
            {nav.map((n) => (
              <Link key={n.href} href={n.href} className="rounded-md px-3 py-1.5 hover:bg-slate-100">
                {n.label}
              </Link>
            ))}
            <Link href="/approvals" className="rounded-md px-3 py-1.5 hover:bg-slate-100">
              Approvals
              {pendingApprovals ? <span className="ml-1 rounded-full bg-amber-100 px-1.5 text-xs text-amber-800">{pendingApprovals}</span> : null}
            </Link>
            {user.userType === "TECHNICIAN" ? (
              <Link href="/" className="rounded-md px-3 py-1.5 text-slate-500 hover:bg-slate-100">
                Technician console
              </Link>
            ) : null}
          </nav>
          <NotificationBell href="/portal/notifications" unread={unread} />
          <UserMenu name={user.name} email={user.email} />
        </div>
      </header>
      <main className="mx-auto w-full max-w-5xl flex-1 px-4 py-8">{children}</main>
    </div>
  );
}
