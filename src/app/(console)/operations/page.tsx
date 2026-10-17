import Link from "next/link";
import { redirect } from "next/navigation";
import { Card, PageHeader } from "@/components/ui";
import { can, requireUser } from "@/lib/auth/session";

const MODULES = [
  { href: "/contracts", module: "contracts", title: "Contracts", text: "Vendor contracts, end dates and renewal reminders." },
  { href: "/purchases", module: "purchases", title: "Purchase orders", text: "Raise, approve, order and receive goods into assets." },
  { href: "/projects", module: "projects", title: "Projects", text: "Milestones, tasks and a timeline for bigger work." },
  { href: "/maintenance", module: "maintenance", title: "Preventive maintenance", text: "Routine requests and changes raised on a schedule." },
] as const;

export default async function OperationsPage() {
  const user = await requireUser();
  const shown = MODULES.filter((m) => can(user, m.module, "view"));
  if (!shown.length) redirect("/forbidden");
  return (
    <div>
      <PageHeader title="Operations" description="Contracts, purchasing, projects and planned maintenance." />
      <div className="grid gap-4 sm:grid-cols-2">
        {shown.map((m) => (
          <Link key={m.href} href={m.href}>
            <Card className="h-full p-5 hover:border-indigo-300">
              <h2 className="font-semibold text-indigo-700">{m.title}</h2>
              <p className="mt-1 text-sm text-slate-600">{m.text}</p>
            </Card>
          </Link>
        ))}
      </div>
    </div>
  );
}
