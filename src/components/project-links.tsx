import Link from "next/link";
import type { CurrentUser } from "@/lib/auth/user-context";
import { db } from "@/lib/db";
import { projectWhereFor } from "@/lib/projects/service";
import { getSetting } from "@/lib/settings";

/** The projects a request or change is associated with (only those the viewer may see). */
export async function ProjectLinks({ user, requestId, changeId }: { user: CurrentUser; requestId?: string; changeId?: string }) {
  const scope = projectWhereFor(user, "view");
  if (!scope) return null;
  const projects = await db.project.findMany({
    where: { AND: [scope, requestId ? { requestLinks: { some: { requestId } } } : { changeLinks: { some: { changeId } } }] },
    select: { id: true, number: true, title: true },
    orderBy: { number: "asc" },
  });
  if (!projects.length) return null;
  const { projectPrefix } = await getSetting("operations");
  return (
    <p className="text-sm">
      <span className="text-slate-500">Part of project{projects.length > 1 ? "s" : ""}: </span>
      {projects.map((p, i) => (
        <span key={p.id}>
          {i ? ", " : ""}
          <Link href={`/projects/${p.id}`} className="text-indigo-700 hover:underline">
            {projectPrefix}
            {p.number} {p.title}
          </Link>
        </span>
      ))}
    </p>
  );
}
