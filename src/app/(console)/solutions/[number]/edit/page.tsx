import { RecordFieldInputs } from "@/components/record-field-inputs";
import { recordFieldDefs } from "@/lib/record-fields";
import { notFound, redirect } from "next/navigation";
import { FormScreen } from "@/components/screens";
import { can, requireUser } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { getSetting } from "@/lib/settings";
import { canEditSolution, latestSentBack, solutionRef } from "@/lib/solutions/service";
import { loadTopicTree } from "@/lib/solutions/topics";
import { solutionFiles } from "@/lib/solutions/files";
import { saveSolution } from "../../actions";
import { SolutionForm } from "../../solution-form";
import { recordNumber } from "@/lib/record-number";

export default async function EditSolutionPage({ params }: PageProps<"/solutions/[number]/edit">) {
  const user = await requireUser();
  const solPrefix = (await getSetting("solutions")).prefix;
  if (!can(user, "solutions", "view")) redirect("/forbidden");
  const number = recordNumber((await params).number) ?? 0;
  const solution = Number.isInteger(number) ? await db.solution.findUnique({ where: { number } }) : null;
  if (!solution || solution.isDeleted) notFound();
  if (!canEditSolution(user.id, can(user, "solutions", "edit"), solution)) redirect("/forbidden");
  const [topics, settings, revisions] = await Promise.all([
    loadTopicTree(),
    getSetting("solutions"),
    db.solutionRevision.findMany({ where: { solutionId: solution.id, status: { in: ["PENDING", "APPROVED", "REJECTED"] } } }),
  ]);
  // The same rule as the service: with "approve own" off, an approver's text also waits.
  const direct = !settings.requireApproval || (can(user, "solutions", "approve") && settings.approveOwn);
  const published = solution.status === "APPROVED";
  const pending = revisions.find((r) => r.status === "PENDING");
  const sentBack = pending ? null : latestSentBack(revisions);
  // Further edits refine the waiting proposal (or the author's sent-back one) instead of
  // starting again from the published text.
  const base = pending ?? (sentBack?.authorId === user.id ? sentBack : null);
  const values = published && !direct && base ? { ...solution, title: base.title, content: base.content, contentHtml: base.contentHtml, keywords: base.keywords, topicId: base.topicId, isPublic: base.isPublic } : solution;
  const note = !published
    ? undefined
    : direct
      ? pending
        ? "Saving publishes your text straight away and withdraws the changes waiting for approval."
        : undefined
      : pending
        ? "You are editing the changes waiting for approval. The published text stays live until they are approved."
        : "This article is published. Your changes are reviewed before they replace the published text, which stays live meanwhile.";
  const back = `/solutions/${number}`;

  return (
    <FormScreen
      title={`Edit ${solutionRef(number, solPrefix)}`}
      subtitle={solution.title}
      back={back}
    >
      {note ? (
        <p role="status" className="mb-5 rounded-md bg-slate-50 px-3 py-2 text-[0.8667rem] text-slate-700">
          {note}
        </p>
      ) : null}
      <SolutionForm
        groups={(await db.technicianGroup.findMany({ orderBy: { name: "asc" }, select: { id: true, name: true } })).map((g) => ({ value: g.id, label: g.name }))}
        userGroups={(await db.userGroup.findMany({ orderBy: { name: "asc" }, select: { id: true, name: true } })).map((g) => ({ value: g.id, label: g.name }))}
        action={saveSolution.bind(null, solution.id, null)}
        topics={topics}
        values={values}
        showFiles={false}
        existingFiles={await solutionFiles(solution.id)}
        published={published}
        additional={<RecordFieldInputs defs={await recordFieldDefs("SOLUTION")} values={solution.customFields} />}
        submitLabel={direct ? "Save and publish" : published ? "Propose changes for approval" : "Save and submit for approval"}
        cancelHref={back}
      />
    </FormScreen>
  );
}
