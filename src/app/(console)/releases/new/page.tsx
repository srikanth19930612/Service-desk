import Link from "next/link";
import { redirect } from "next/navigation";
import { PageHeader } from "@/components/ui";
import { can, requireUser } from "@/lib/auth/session";
import { changeWhereFor } from "@/lib/changes/scope";
import { db } from "@/lib/db";
import { loadReleaseOptions } from "@/lib/releases/options";
import { saveRelease } from "../actions";
import { ReleaseForm } from "../release-form";

export default async function NewReleasePage({ searchParams }: PageProps<"/releases/new">) {
  const user = await requireUser();
  if (!can(user, "releases", "create")) redirect("/forbidden");
  const fromNumber = Number((await searchParams).fromChange);
  const scope = changeWhereFor(user, "view");
  const source =
    Number.isInteger(fromNumber) && fromNumber > 0 && scope
      ? await db.change.findFirst({ where: { AND: [scope, { number: fromNumber }] }, select: { id: true, number: true, title: true, description: true, priorityId: true, riskId: true, siteId: true, groupId: true } })
      : null;
  const options = await loadReleaseOptions();
  return (
    <div>
      <Link href="/releases" className="text-sm text-indigo-700 hover:underline">
        ← Releases
      </Link>
      <PageHeader title="New release" description={source ? `Starting from change #${source.number}; it will be linked to this release.` : undefined} />
      <ReleaseForm
        action={saveRelease.bind(null, null, source?.id ?? null)}
        options={options}
        values={source ? { ...source } : {}}
        requester={{ id: user.id, name: user.name, email: user.email }}
        canAssign={can(user, "releases", "assign")}
        submitLabel="Create release"
      />
    </div>
  );
}
