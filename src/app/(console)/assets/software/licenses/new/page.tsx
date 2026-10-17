import Link from "next/link";
import { redirect } from "next/navigation";
import { PageHeader } from "@/components/ui";
import { can, requireUser } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { saveLicenseAction } from "../../actions";
import { LicenseForm } from "../../license-form";

export default async function NewLicensePage() {
  const user = await requireUser();
  if (!can(user, "assets", "edit")) redirect("/forbidden");
  const [software, vendors] = await Promise.all([
    db.software.findMany({ where: { isActive: true }, orderBy: { name: "asc" } }),
    db.vendor.findMany({ where: { isActive: true }, orderBy: { name: "asc" } }),
  ]);
  return (
    <div>
      <Link href="/assets/software" className="text-sm text-indigo-700 hover:underline">
        ← Software and licences
      </Link>
      <PageHeader title="New licence" />
      <LicenseForm
        action={saveLicenseAction.bind(null, null)}
        software={software.map((s) => ({ value: s.id, label: s.name }))}
        vendors={vendors.map((v) => ({ value: v.id, label: v.name }))}
        values={{}}
        hasKey={false}
        canSeeKey={can(user, "admin.assets", "manage")}
        submitLabel="Add licence"
      />
    </div>
  );
}
