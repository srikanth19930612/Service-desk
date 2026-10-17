import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { PageHeader } from "@/components/ui";
import { can, requireUser } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { saveLicenseAction } from "../../../actions";
import { LicenseForm } from "../../../license-form";

export default async function EditLicensePage({ params }: PageProps<"/assets/software/licenses/[id]/edit">) {
  const user = await requireUser();
  if (!can(user, "assets", "edit")) redirect("/forbidden");
  const { id } = await params;
  const [license, software, vendors] = await Promise.all([
    db.softwareLicense.findUnique({ where: { id } }),
    db.software.findMany({ where: { isActive: true }, orderBy: { name: "asc" } }),
    db.vendor.findMany({ where: { isActive: true }, orderBy: { name: "asc" } }),
  ]);
  if (!license) notFound();
  // The stored key is never sent back into the form.
  const { licenseKey, ...values } = license;
  return (
    <div>
      <Link href={`/assets/software/licenses/${id}`} className="text-sm text-indigo-700 hover:underline">
        ← {license.name}
      </Link>
      <PageHeader title={`Edit ${license.name}`} />
      <LicenseForm
        action={saveLicenseAction.bind(null, id)}
        software={software.map((s) => ({ value: s.id, label: s.name }))}
        vendors={vendors.map((v) => ({ value: v.id, label: v.name }))}
        values={values}
        hasKey={Boolean(licenseKey)}
        canSeeKey={can(user, "admin.assets", "manage")}
        submitLabel="Save changes"
      />
    </div>
  );
}
