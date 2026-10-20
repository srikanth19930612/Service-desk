import Link from "next/link";
import { logout } from "@/app/login/actions";

const initials = (name: string) =>
  name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0]!.toUpperCase())
    .join("");

/** The avatar at the right of the top bar: opens the account menu with sign-out. Extra `links` sit above My account. */
export function UserMenu({ name, email, links = [] }: { name: string; email: string; links?: { href: string; label: string }[] }) {
  return (
    <details data-menu="account" className="relative">
      <summary
        aria-label="Account menu"
        className="flex h-8 w-8 cursor-pointer list-none items-center justify-center rounded-full bg-indigo-600 text-xs font-semibold text-white ring-offset-2 hover:ring-2 hover:ring-indigo-200"
      >
        {initials(name) || "?"}
      </summary>
      <div className="absolute right-0 z-50 mt-2 w-64 rounded-md border border-sd-border bg-white p-3 shadow-lg">
        <div className="mb-3 flex items-center gap-3">
          <span className="flex h-10 w-10 items-center justify-center rounded-full bg-indigo-600 text-sm font-semibold text-white" aria-hidden>
            {initials(name) || "?"}
          </span>
          <div className="min-w-0 leading-tight">
            <div className="truncate text-[0.8667rem] font-medium text-sd-title">{name}</div>
            <div className="truncate text-xs text-sd-muted">{email}</div>
          </div>
        </div>
        {links.map((l) => (
          <Link key={l.href} href={l.href} className="block rounded px-2 py-1.5 text-[0.8667rem] text-slate-700 hover:bg-slate-50">
            {l.label}
          </Link>
        ))}
        <Link href="/account" className="block rounded px-2 py-1.5 text-[0.8667rem] text-slate-700 hover:bg-slate-50">
          My account
        </Link>
        <form action={logout}>
          <button type="submit" className="block w-full rounded px-2 py-1.5 text-left text-[0.8667rem] text-red-700 hover:bg-red-50">
            Sign out
          </button>
        </form>
      </div>
    </details>
  );
}
