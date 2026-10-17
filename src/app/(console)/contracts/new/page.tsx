import Link from "next/link";
import { redirect } from "next/navigation";
import { PageHeader } from "@/components/ui";
import { can, requireUser } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { saveContractAction } from "../actions";
import { ContractForm } from "../contract-form";

export default async function NewContractPage() {
  const user = await requireUser();
  if (!can(user, "contracts", "create")) redirect("/forbidden");
  const [types, vendors, techs] = await Promise.all([
    db.contractType.findMany({ where: { isActive: true }, orderBy: { name: "asc" } }),
    db.vendor.findMany({ where: { isActive: true }, orderBy: { name: "asc" } }),
    db.user.findMany({ where: { userType: "TECHNICIAN", isActive: true }, orderBy: { name: "asc" }, select: { id: true, name: true } }),
  ]);
  const opt = (r: { id: string; name: string }[]) => r.map((x) => ({ value: x.id, label: x.name }));
  return (
    <div>
      <Link href="/contracts" className="text-sm text-indigo-700 hover:underline">
        ← Contracts
      </Link>
      <PageHeader title="New contract" />
      <ContractForm
        action={saveContractAction.bind(null, null)}
        types={opt(types)}
        vendors={opt(vendors)}
        technicians={opt(techs)}
        values={{}}
        owner={{ id: user.id, name: user.name, email: user.email }}
        submitLabel="Add contract"
      />
    </div>
  );
}
