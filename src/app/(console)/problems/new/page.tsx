import Link from "next/link";
import { redirect } from "next/navigation";
import { PageHeader } from "@/components/ui";
import { can, requireUser } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { loadProblemOptions } from "@/lib/problems/options";
import { oneRequestWhere, requestWhereFor } from "@/lib/requests/scope";
import { saveProblem } from "../actions";
import { ProblemForm } from "../problem-form";

export default async function NewProblemPage({ searchParams }: PageProps<"/problems/new">) {
  const user = await requireUser();
  if (!can(user, "problems", "create")) redirect("/forbidden");
  const sp = await searchParams;
  const fromNumber = Number(sp.fromRequest);
  // Starting from a request copies its subject, description and classification.
  const scope = requestWhereFor(user, "edit");
  const source =
    Number.isInteger(fromNumber) && fromNumber > 0 && scope
      ? await db.request.findFirst({
          where: { AND: [scope, { number: fromNumber }] },
          select: { id: true, number: true, subject: true, description: true, priorityId: true, impactId: true, urgencyId: true, categoryId: true, subCategoryId: true, itemId: true, siteId: true, groupId: true, problemId: true },
        })
      : null;
  const fromRequestId = source && !source.problemId && oneRequestWhere(user, "edit", source.id) ? source.id : null;
  const options = await loadProblemOptions();

  return (
    <div>
      <Link href="/problems" className="text-sm text-indigo-700 hover:underline">
        ← Problems
      </Link>
      <PageHeader
        title="New problem"
        description={source ? `Starting from request #${source.number}; it will be linked to this problem.` : "Record the underlying cause behind one or more incidents."}
      />
      <ProblemForm
        action={saveProblem.bind(null, null, fromRequestId)}
        options={options}
        values={source ? { ...source, title: source.subject, status: "OPEN" } : { status: "OPEN" }}
        reportedBy={{ id: user.id, name: user.name, email: user.email }}
        canAssign={can(user, "problems", "assign")}
        submitLabel="Create problem"
      />
    </div>
  );
}
