import Link from "next/link";
import { Badge, ButtonLink, PageHeader, Table, Td } from "@/components/ui";
import { requireAdmin } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { normalizePermissions, PROJECT_AREAS, PROJECT_VISIBILITY } from "@/lib/projects/permissions";

/** What a role's grid allows on one area, in a few words. */
function summary(ops: ReturnType<typeof normalizePermissions>["projects"]) {
  if (ops.full) return "Full control";
  const list = (["view", "add", "edit", "delete"] as const).filter((o) => ops[o]);
  return list.length ? list.map((o) => o[0].toUpperCase() + o.slice(1)).join(", ") : "None";
}

export default async function ProjectRolesPage() {
  await requireAdmin("admin.assets");
  const roles = await db.projectRole.findMany({ orderBy: [{ sortOrder: "asc" }, { name: "asc" }], include: { _count: { select: { members: true, templateMembers: true } } } });
  return (
    <div>
      <PageHeader
        title="Project roles"
        description="What project members may do in the projects they belong to: the project, its milestones and its tasks. The project manager and whoever created a project always have full control of it."
        actions={<ButtonLink href="/admin/project-roles/new">New project role</ButtonLink>}
      />
      <Table head={["Role", "Description", ...PROJECT_AREAS.map((a) => a.label), "Sees", "Members", ""]}>
        {roles.map((r) => {
          const perms = normalizePermissions(r.permissions);
          return (
            <tr key={r.id} className="hover:bg-slate-50">
              <Td>
                <Link href={`/admin/project-roles/${r.id}`} className="font-medium text-indigo-700 hover:underline">
                  {r.name}
                </Link>
              </Td>
              <Td className="text-slate-500">{r.description}</Td>
              {PROJECT_AREAS.map((a) => (
                <Td key={a.key} className="whitespace-nowrap">
                  {summary(perms[a.key])}
                </Td>
              ))}
              <Td className="whitespace-nowrap">{PROJECT_VISIBILITY.find((v) => v.value === r.visibility)?.label}</Td>
              <Td className="tabular-nums whitespace-nowrap">
                {r._count.members}
                {/* Phase 186: members of project templates hold roles too. */}
                {r._count.templateMembers ? <span className="block text-xs text-sd-muted">+ {r._count.templateMembers} in project templates</span> : null}
              </Td>
              <Td className="space-x-1 whitespace-nowrap">
                {r.systemKey ? <Badge>Built-in</Badge> : null}
                {r.isActive ? null : <Badge>Inactive</Badge>}
              </Td>
            </tr>
          );
        })}
      </Table>
    </div>
  );
}
