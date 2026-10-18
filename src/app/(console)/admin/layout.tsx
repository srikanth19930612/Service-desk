import Link from "next/link";
import { redirect } from "next/navigation";
import { can, requireUser } from "@/lib/auth/session";
import { ADMIN_SECTIONS } from "./nav";

/** Setup pages: the full tree of settings in a panel on the left, as in the reference. */
export default async function AdminLayout({ children }: LayoutProps<"/admin">) {
  const user = await requireUser();
  const sections = ADMIN_SECTIONS.filter((s) => can(user, s.module, "manage"));
  if (sections.length === 0) redirect("/forbidden");

  return (
    <div className="-m-4 flex min-h-full flex-col md:-m-6 md:flex-row">
      <aside className="w-full shrink-0 border-b border-sd-border bg-white md:sticky md:top-12 md:max-h-[calc(100vh-3rem)] md:w-60 md:overflow-y-auto md:border-b-0 md:border-r">
        <Link href="/admin" className="block border-b border-sd-border px-4 py-3 text-[13px] font-semibold text-sd-title">
          Setup
        </Link>
        <nav className="px-2 py-2 text-[13px]" aria-label="Setup">
          {sections.map((s) => (
            <div key={s.title} className="mb-3">
              <div className="px-2 pb-1 text-[11px] font-semibold uppercase tracking-wide text-slate-400">{s.title}</div>
              <ul>
                {s.links.map((l) => (
                  <li key={l.href}>
                    <Link href={l.href} className="block rounded px-2 py-1 text-slate-700 hover:bg-sd-canvas hover:text-indigo-700">
                      {l.label}
                    </Link>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </nav>
      </aside>
      <section className="min-w-0 flex-1 p-4 md:p-6">{children}</section>
    </div>
  );
}
