import Link from "next/link";
import { redirect } from "next/navigation";
import { PageHeader } from "@/components/ui";
import { can, requireUser } from "@/lib/auth/session";
import { loadChangeOptions } from "@/lib/changes/options";
import { db } from "@/lib/db";
import { requestWhereFor } from "@/lib/requests/scope";
import { saveChange } from "../actions";
import { ChangeForm } from "../change-form";

export default async function NewChangePage({ searchParams }: PageProps<"/changes/new">) {
  const user = await requireUser();
  if (!can(user, "changes", "create")) redirect("/forbidden");
  const fromNumber = Number((await searchParams).fromRequest);
  const scope = requestWhereFor(user, "view");
  // Starting from a request copies its subject and classification and links it.
  const source =
    Number.isInteger(fromNumber) && fromNumber > 0 && scope
      ? await db.request.findFirst({
          where: { AND: [scope, { number: fromNumber }] },
          select: {
            id: true,
            number: true,
            subject: true,
            description: true,
            priorityId: true,
            impactId: true,
            urgencyId: true,
            categoryId: true,
            subCategoryId: true,
            itemId: true,
            siteId: true,
            requester: { select: { id: true, name: true, email: true } },
          },
        })
      : null;
  const options = await loadChangeOptions();

  return (
    <div>
      <Link href="/changes" className="text-sm text-indigo-700 hover:underline">
        ← Changes
      </Link>
      <PageHeader title="New change" description={source ? `Starting from request #${source.number}; it will be linked as the request that started this change.` : undefined} />
      <ChangeForm
        action={saveChange.bind(null, null, source?.id ?? null)}
        options={options}
        values={source ? { ...source, title: source.subject } : {}}
        requester={source?.requester ?? { id: user.id, name: user.name, email: user.email }}
        canAssign={can(user, "changes", "assign")}
        canChangeWorkflow={can(user, "changes", "approve")}
        submitLabel="Create change"
      />
    </div>
  );
}
