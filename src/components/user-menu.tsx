import Link from "next/link";
import { logout } from "@/app/login/actions";

export function UserMenu({ name, email }: { name: string; email: string }) {
  return (
    <div className="flex items-center gap-3">
      <Link href="/account" className="text-right leading-tight hover:underline">
        <div className="text-sm font-medium">{name}</div>
        <div className="text-xs text-slate-500">{email}</div>
      </Link>
      <form action={logout}>
        <button
          type="submit"
          className="rounded-md border border-slate-300 px-3 py-1.5 text-sm hover:bg-slate-100"
        >
          Sign out
        </button>
      </form>
    </div>
  );
}
