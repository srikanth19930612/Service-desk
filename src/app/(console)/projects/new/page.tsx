import Link from "next/link";
import { redirect } from "next/navigation";
import { PageHeader } from "@/components/ui";
import { can, requireUser } from "@/lib/auth/session";
import { saveProjectAction } from "../actions";
import { ProjectForm } from "../project-form";

export default async function NewProjectPage() {
  const user = await requireUser();
  if (!can(user, "projects", "create")) redirect("/forbidden");
  return (
    <div>
      <Link href="/projects" className="text-sm text-indigo-700 hover:underline">
        ← Projects
      </Link>
      <PageHeader title="New project" description="The project manager is added as a member." />
      <ProjectForm action={saveProjectAction.bind(null, null)} values={{}} owner={{ id: user.id, name: user.name, email: user.email }} submitLabel="Create project" />
    </div>
  );
}
