import { notFound, redirect } from "next/navigation";
import { PrintButton } from "@/components/print-button";
import { can, requireUser } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { recordNumber } from "@/lib/record-number";
import { getSetting } from "@/lib/settings";
import { STATUS_BADGE } from "@/lib/solutions/labels";
import { sharedWith, solutionRef } from "@/lib/solutions/service";
import { loadTopicTree } from "@/lib/solutions/topics";
import { formatDateTime } from "@/lib/time";
import { RichText } from "@/components/rich-text";

/** A printable solution (the reference's Print): the same access as the solution page, laid out for paper. */
export default async function PrintSolutionPage({ params }: PageProps<"/print/solutions/[number]">) {
  const user = await requireUser();
  if (user.userType !== "TECHNICIAN") redirect("/portal");
  const number = recordNumber((await params).number) ?? 0;
  if (!Number.isInteger(number) || !can(user, "solutions", "view")) notFound();
  const s = await db.solution.findUnique({ where: { number }, include: { author: { select: { name: true } }, approvedBy: { select: { name: true } } } });
  if (!s || !sharedWith(s, { id: user.id, groupIds: user.groupIds, canApprove: can(user, "solutions", "approve") })) notFound();
  const [kb, tree] = await Promise.all([getSetting("solutions"), loadTopicTree()]);
  const row = (label: string, value: string | null | undefined) => (
    <div className="flex gap-2 py-0.5">
      <dt className="w-36 shrink-0 text-slate-500">{label}</dt>
      <dd>{value || "—"}</dd>
    </div>
  );

  return (
    <main className="mx-auto max-w-3xl bg-white p-6 text-sm text-slate-900 print:p-0">
      <div className="mb-4 flex items-start justify-between gap-4">
        <div>
          <p className="text-xs text-slate-500">{solutionRef(s.number, kb.prefix)} · Solution</p>
          <h1 className="text-xl font-semibold">{s.title}</h1>
        </div>
        <PrintButton />
      </div>
      <dl className="mb-5 grid gap-x-6 sm:grid-cols-2">
        {row("Topic", tree.find((t) => t.id === s.topicId)?.path)}
        {row("Status", STATUS_BADGE[s.status]?.label ?? s.status)}
        {row("Visibility", s.isPublic ? "Public" : "Internal")}
        {row("Author", s.author?.name)}
        {row("Approved by", s.approvedBy?.name)}
        {row("Created", formatDateTime(s.createdAt))}
        {row("Updated", formatDateTime(s.updatedAt))}
        {row("Review by", s.reviewAt ? formatDateTime(s.reviewAt) : null)}
        {row("Expires", s.expiresAt ? formatDateTime(s.expiresAt) : "Never")}
        {row("Keywords", s.keywords.join(", "))}
      </dl>
      {/* Plain text only, as on the solution page. */}
      <RichText html={s.contentHtml} text={s.content} className="mb-5 leading-relaxed" />
      <p className="text-xs text-slate-400">Printed {formatDateTime(new Date())}</p>
    </main>
  );
}
