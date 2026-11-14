// Phase 177: a project's task dependency diagram laid out for paper (the reference's Save As PDF),
// for the people who may see the project.
import { notFound, redirect } from "next/navigation";
import { DependencyDiagram, DependencyList } from "@/components/dependency-diagram";
import { PrintButton } from "@/components/print-button";
import { requireUser } from "@/lib/auth/session";
import { projectDependencies } from "@/lib/projects/dependency-data";
import { formatDateTime } from "@/lib/time";

export default async function PrintProjectDependenciesPage({ params, searchParams }: PageProps<"/print/projects/[id]/dependencies">) {
  const user = await requireUser();
  if (user.userType !== "TECHNICIAN") redirect("/portal");
  const { id } = await params;
  const vertical = (await searchParams).dir === "vertical";
  const data = await projectDependencies(user, id);
  if (!data) notFound();
  return (
    <main className="bg-white p-6 text-sm text-slate-900 print:p-0">
      <div className="mb-4 flex items-start justify-between gap-4">
        <div>
          <p className="text-xs text-slate-500">
            {data.ref} · {data.title}
          </p>
          <h1 className="text-xl font-semibold">Task dependency</h1>
          <p className="text-xs text-slate-500">As of {formatDateTime(new Date())}</p>
        </div>
        <PrintButton />
      </div>
      <DependencyDiagram graph={data.graph} vertical={vertical} hrefOf={() => "#"} label={`Task dependency diagram of ${data.title}`} />
      <div className="mt-4">
        <DependencyList graph={data.graph} />
      </div>
    </main>
  );
}
