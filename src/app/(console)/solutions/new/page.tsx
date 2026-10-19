import { RecordFieldInputs } from "@/components/record-field-inputs";
import { recordFieldDefs } from "@/lib/record-fields";
import Link from "next/link";
import { redirect } from "next/navigation";
import { FormScreen } from "@/components/screens";
import { ButtonLink } from "@/components/ui";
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
  const [topics, settings, templates] = await Promise.all([
    loadTopicTree(),
    getSetting("solutions"),
    db.solutionTemplate.findMany({ where: { isActive: true }, orderBy: { name: "asc" } }),
  ]);
  const template = typeof sp.template === "string" ? templates.find((t) => t.id === sp.template) : undefined;

  // "Create solution from request": start from its subject and resolution.
  let from: { id: string; subject: string; resolution: string | null } | null = null;
  const fromNumber = Number(sp.fromRequest);
  const scope = requestWhereFor(user, "view");
  if (fromNumber && scope) {
    from = await db.request.findFirst({ where: { AND: [scope, { number: fromNumber }] }, select: { id: true, subject: true, resolution: true } });
  }
  // The same rule as the service: with "approve own" off, an approver's text also waits.
  const direct = !settings.requireApproval || (can(user, "solutions", "approve") && settings.approveOwn);

  return (
    <FormScreen
      title="New solution"
      subtitle={from ? `Written from request #${fromNumber}.` : undefined}
      right={
        <ButtonLink href="/solutions" variant="secondary">
          Cancel
        </ButtonLink>
      }
    >
      {templates.length ? (
        <nav className="mb-5 flex flex-wrap items-center gap-2 text-[13px]" aria-label="Start from a template">
          <span className="text-sd-muted">Start from:</span>
          {templates.map((t) => (
            <Link
              key={t.id}
              href={`/solutions/new?template=${t.id}${fromNumber ? `&fromRequest=${fromNumber}` : ""}`}
              className={`rounded-full border px-3 py-1 ${t.id === template?.id ? "border-indigo-300 bg-indigo-50 text-indigo-700" : "border-sd-input text-slate-600 hover:bg-slate-50"}`}
            >
              {t.name}
            </Link>
          ))}
        </nav>
      ) : null}
      <SolutionForm
        groups={(await db.technicianGroup.findMany({ orderBy: { name: "asc" }, select: { id: true, name: true } })).map((g) => ({ value: g.id, label: g.name }))}
        userGroups={(await db.userGroup.findMany({ orderBy: { name: "asc" }, select: { id: true, name: true } })).map((g) => ({ value: g.id, label: g.name }))}
        key={template?.id ?? "blank"}
        action={saveSolution.bind(null, null, from?.id ?? null)}
        topics={topics}
        values={{
          // A request's own subject and resolution win over the template's outline.
          title: from?.subject ?? template?.title,
          content: from?.resolution || template?.content || "",
          keywords: template?.keywords,
          topicId: template?.topicId,
        }}
        showFiles
        submitLabel={direct ? "Publish" : "Submit for approval"}
        cancelHref="/solutions"
        additional={<RecordFieldInputs defs={await recordFieldDefs("SOLUTION")} values={{}} />}
      />
    </FormScreen>
  );
}
