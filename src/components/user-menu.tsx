import Link from "next/link";
import { setAvailabilityAction } from "@/app/account/actions";
import { logout } from "@/app/login/actions";
import type { Availability } from "@/lib/availability";

const initials = (name: string) =>
  name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0]!.toUpperCase())
    .join("");

const menuButton = "block w-full rounded-md px-2 py-1.5 text-left text-[0.8125rem] text-sd-text hover:bg-slate-100";

/**
 * The avatar at the right of the top bar: opens the account menu with sign-out. Extra `links`
 * sit above My account. Technicians also see their availability and, when the request settings
 * let them, can change it.
 */
export function UserMenu({ name, email, links = [], availability }: { name: string; email: string; links?: { href: string; label: string }[]; availability?: Availability | null }) {
  return (
    <details data-menu="account" className="relative">
      <summary
        aria-label="Account menu"
        className="flex h-10 w-10 cursor-pointer list-none items-center justify-center rounded-full bg-linear-to-br from-indigo-500 to-sd-coral text-[0.8125rem] font-bold text-white shadow-card ring-offset-2 ring-offset-sd-canvas hover:ring-2 hover:ring-indigo-300 [&::-webkit-details-marker]:hidden"
      >
        {initials(name) || "?"}
      </summary>
      <div className="absolute right-0 z-50 mt-2 w-64 rounded-[0.875rem] border border-sd-border bg-white p-2 shadow-pop">
        <div className="mb-2 flex items-center gap-3 border-b border-sd-border px-1 pb-3 pt-1">
          <span className="flex h-10 w-10 items-center justify-center rounded-full bg-linear-to-br from-indigo-500 to-sd-coral text-sm font-bold text-white" aria-hidden>
            {initials(name) || "?"}
          </span>
          <div className="min-w-0 leading-tight">
            <div className="truncate text-[0.875rem] font-medium text-sd-title">{name}</div>
            <div className="truncate text-xs text-sd-muted">{email}</div>
          </div>
        </div>
        {availability ? (
          <div data-availability={availability.available ? "available" : "unavailable"} className="mb-2 border-b border-sd-border pb-2">
            <div className="flex items-center gap-2 px-2 py-1 text-[0.8125rem] text-sd-text">
              <span aria-hidden className={`h-2 w-2 rounded-full ${availability.available ? "bg-emerald-500" : "bg-red-500"}`} />
              {availability.available ? "Available" : "Unavailable"}
              <span className="text-xs text-sd-muted">
                {availability.by === "mark" ? "(set by you)" : availability.by === "leave" ? "(on leave)" : ""}
              </span>
            </div>
            {availability.canChange ? (
              <>
                <form action={setAvailabilityAction.bind(null, availability.available ? "unavailable" : "available")}>
                  <button type="submit" className={menuButton}>
                    {availability.available ? "Mark me unavailable" : "Mark me available"}
                  </button>
                </form>
                {availability.marked !== null ? (
                  <form action={setAvailabilityAction.bind(null, "system")}>
                    <button type="submit" className={menuButton}>
                      Clear my mark
                    </button>
                  </form>
                ) : null}
              </>
            ) : null}
          </div>
        ) : null}
        {links.map((l) => (
          <Link key={l.href} href={l.href} className="block rounded-md px-2 py-1.5 text-[0.8125rem] text-sd-text hover:bg-slate-100">
            {l.label}
          </Link>
        ))}
        <Link href="/account" className="block rounded-md px-2 py-1.5 text-[0.8125rem] text-sd-text hover:bg-slate-100">
          My account
        </Link>
        <form action={logout}>
          <button type="submit" className="block w-full rounded-md px-2 py-1.5 text-left text-[0.8125rem] text-red-700 hover:bg-red-50">
            Sign out
          </button>
        </form>
      </div>
    </details>
  );
}
