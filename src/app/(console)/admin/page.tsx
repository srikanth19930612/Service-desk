import Link from "next/link";
import { Card, PageHeader } from "@/components/ui";
import { can, requireUser } from "@/lib/auth/session";
import { ADMIN_SECTIONS } from "./nav";

export default async function AdminHome() {
  const user = await requireUser();
  return (
    <div>
      <PageHeader title="Admin" description="Configure the service desk." />
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {ADMIN_SECTIONS.filter((s) => can(user, s.module, "manage")).map((s) => (
          <Card key={s.title} className="p-4">
            <h2 className="mb-2 font-semibold">{s.title}</h2>
            <ul className="space-y-1 text-sm">
              {s.links.map((l) => (
                <li key={l.href}>
                  <Link href={l.href} className="text-indigo-700 hover:underline">
                    {l.label}
                  </Link>
                </li>
              ))}
            </ul>
          </Card>
        ))}
      </div>
    </div>
  );
}
