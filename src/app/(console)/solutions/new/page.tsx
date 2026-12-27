import { RecordFieldInputs } from "@/components/record-field-inputs";
import { recordFieldDefs } from "@/lib/record-fields";
import { redirect } from "next/navigation";
import { FormScreen } from "@/components/screens";
import { can, requireUser } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { requestRef } from "@/lib/requests/refs";
import { requestWhereFor } from "@/lib/requests/scope";
import { getSetting } from "@/lib/settings";
import { loadTopicTree } from "@/lib/solutions/topics";
import { saveSolution } from "../actions";
import { SolutionForm } from "../solution-form";
import { recordNumber } from "@/lib/record-number";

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
  let from: { id: string; subject: string; resolution: string | null; resolutionHtml: string | null } | null = null;
  const fromNumber = recordNumber(sp.fromRequest) ?? 0;
  const scope = requestWhereFor(user, "view");
  if (fromNumber && scope) {
    from = await db.request.findFirst({ where: { AND: [scope, { number: fromNumber }] }, select: { id: true, subject: true, resolution: true, resolutionHtml: true } });
  }
  // The same rule as the service: with "approve own" off, an approver's text also waits.
  const direct = !settings.requireApproval || (can(user, "solutions", "approve") && settings.approveOwn);

  return (
    <FormScreen
      title="New solution"
      subtitle={from ? `Written from request ${await requestRef(fromNumber)}.` : undefined}
      back="/solutions"
      template={{
        options: templates.map((t) => ({ id: t.id, name: t.name })),
        current: template?.id,
        keep: fromNumber ? { fromRequest: String(fromNumber) } : undefined,
      }}
    >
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
          contentHtml: from?.resolution ? from.resolutionHtml : null,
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
