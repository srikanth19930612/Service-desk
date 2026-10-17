import Link from "next/link";
import { redirect } from "next/navigation";
import { PageHeader } from "@/components/ui";
import { can, requireUser } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { requestWhereFor } from "@/lib/requests/scope";
import { getSetting } from "@/lib/settings";
import { loadTopicTree } from "@/lib/solutions/topics";
import { saveSolution } from "../actions";
import { SolutionForm } from "../solution-form";

export default async function NewSolutionPage({ searchParams }: PageProps<"/solutions/new">) {
  const user = await requireUser();
  if (!can(user, "solutions", "create")) redirect("/forbidden");
  const sp = await searchParams;
  const [topics, settings] = await Promise.all([loadTopicTree(), getSetting("solutions")]);

  // "Create solution from request": start from its subject and resolution.
  let from: { id: string; subject: string; resolution: string | null } | null = null;
  const fromNumber = Number(sp.fromRequest);
  const scope = requestWhereFor(user, "view");
  if (fromNumber && scope) {
    from = await db.request.findFirst({ where: { AND: [scope, { number: fromNumber }] }, select: { id: true, subject: true, resolution: true } });
  }
  const direct = !settings.requireApproval || can(user, "solutions", "approve");

  return (
    <div>
      <Link href="/solutions" className="text-sm text-indigo-700 hover:underline">
        ← Solutions
      </Link>
      <PageHeader title="New solution" description={from ? `Written from request #${fromNumber}.` : undefined} />
      <SolutionForm
        action={saveSolution.bind(null, null, from?.id ?? null)}
        topics={topics}
        values={{ title: from?.subject, content: from?.resolution ?? "" }}
        showFiles
        submitLabel={direct ? "Publish" : "Submit for approval"}
      />
    </div>
  );
}
