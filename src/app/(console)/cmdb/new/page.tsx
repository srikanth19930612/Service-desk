import Link from "next/link";
import { redirect } from "next/navigation";
import { PageHeader } from "@/components/ui";
import { can, requireUser } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { saveCiAction } from "../actions";
import { CiForm } from "../ci-form";

export default async function NewCiPage() {
  const user = await requireUser();
  if (!can(user, "assets", "create")) redirect("/forbidden");
  const [types, sites] = await Promise.all([db.ciType.findMany({ where: { isActive: true }, orderBy: { name: "asc" } }), db.site.findMany({ orderBy: { name: "asc" } })]);
  return (
    <div>
      <Link href="/cmdb" className="text-sm text-indigo-700 hover:underline">
        ← CMDB
      </Link>
      <PageHeader title="New CI" description="For hardware, add the CI from the asset page instead so the two stay linked." />
      <CiForm
        action={saveCiAction.bind(null, null)}
        types={types.map((t) => ({ value: t.id, label: t.name }))}
        sites={sites.map((s) => ({ value: s.id, label: s.name }))}
        values={{}}
        owner={null}
        submitLabel="Add CI"
      />
    </div>
  );
}
