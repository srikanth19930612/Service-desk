import Link from "next/link";
import { redirect } from "next/navigation";
import { can, requireUser } from "@/lib/auth/session";
import { ADMIN_SECTIONS } from "./nav";

export default async function AdminLayout({ children }: LayoutProps<"/admin">) {
  const user = await requireUser();
  const sections = ADMIN_SECTIONS.filter((s) => can(user, s.module, "manage"));
  if (sections.length === 0) redirect("/forbidden");

  return (
    <div className="flex flex-col gap-6 md:flex-row">
      <aside className="w-full shrink-0 md:w-56">
        <Link href="/admin" className="mb-3 block text-sm font-semibold text-slate-900">
          Admin
        </Link>
        <nav className="space-y-4 text-sm">
          {sections.map((s) => (
            <div key={s.title}>
              <div className="mb-1 text-xs font-semibold uppercase tracking-wide text-slate-400">{s.title}</div>
              <ul>
                {s.links.map((l) => (
                  <li key={l.href}>
                    <Link href={l.href} className="block rounded px-2 py-1 text-slate-700 hover:bg-slate-100">
                      {l.label}
                    </Link>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </nav>
      </aside>
      <section className="min-w-0 flex-1">{children}</section>
    </div>
  );
}
