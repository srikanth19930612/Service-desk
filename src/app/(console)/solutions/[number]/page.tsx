import { BookOpen, ChevronLeft } from "lucide-react";
import { RecordFieldValues } from "@/components/record-field-inputs";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ActionForm, ConfirmButton, FieldError } from "@/components/action-form";
import { Badge, ButtonLink, Card, Field, Select, Textarea } from "@/components/ui";
import { RecordScreen } from "@/components/screens";
import { can, requireUser } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { formatRef } from "@/lib/requests/ref";
import { getSetting } from "@/lib/settings";
import { STATUS_BADGE } from "@/lib/solutions/labels";
import { canEditSolution, latestSentBack, recordView, solutionRef, sharedWith } from "@/lib/solutions/service";
import { loadTopicTree } from "@/lib/solutions/topics";
import { formatDateTime } from "@/lib/time";
import { decide, decideRevisionAction, restore, restoreVersionAction, trash, withdrawRevisionAction } from "../actions";
import { DiffView, MetaChanges } from "@/components/diff-view";

type Snap = { title: string; keywords: string[]; topicId: string | null; isPublic: boolean };

/** Changes other than the text, in words. */
function metaChanges(from: Snap, to: Snap, topicPath: (id: string | null) => string) {
  const out: string[] = [];
  if (from.title !== to.title) out.push(`Title: "${from.title}" → "${to.title}"`);
  if (from.keywords.join(", ") !== to.keywords.join(", ")) out.push(`Keywords: ${from.keywords.join(", ") || "none"} → ${to.keywords.join(", ") || "none"}`);
  if (from.topicId !== to.topicId) out.push(`Topic: ${topicPath(from.topicId)} → ${topicPath(to.topicId)}`);
  if (from.isPublic !== to.isPublic) out.push(to.isPublic ? "Made public" : "Made internal");
  return out;
}

export default async function SolutionPage({ params, searchParams }: PageProps<"/solutions/[number]">) {
  const user = await requireUser();
  const sp = await searchParams;
  const number = Number((await params).number);
  if (!Number.isInteger(number) || !can(user, "solutions", "view")) notFound();
  const solution = await db.solution.findUnique({
    where: { number },
    include: {
      author: { select: { name: true } },
      approvedBy: { select: { name: true } },
      attachments: true,
      requests: { include: { request: { select: { number: true, kind: true, subject: true } } }, orderBy: { createdAt: "desc" }, take: 20 },
    },
  });
  if (!solution) notFound();
  // Shared with other technician groups only.
  if (!sharedWith(solution, { id: user.id, groupIds: user.groupIds, canApprove: can(user, "solutions", "approve") })) notFound();
  if (!solution.isDeleted) await recordView(solution.id);
  const [tree, settings, revisions] = await Promise.all([
    loadTopicTree(),
    getSetting("requests"),
    db.solutionRevision.findMany({
      where: { solutionId: solution.id, status: { in: ["PENDING", "APPROVED", "REJECTED"] } },
      include: { author: { select: { name: true } }, decidedBy: { select: { name: true } } },
      orderBy: [{ version: { sort: "desc", nulls: "first" } }],
    }),
  ]);
  const topic = tree.find((t) => t.id === solution.topicId);
  const topicPath = (id: string | null) => (id ? (tree.find((t) => t.id === id)?.path ?? "removed topic") : "none");
  const badge = STATUS_BADGE[solution.status];
  const now = new Date();
  const pending = revisions.find((r) => r.status === "PENDING");
  const versions = revisions.filter((r) => r.status === "APPROVED");
  const latest = versions[0]?.version ?? null;
  const sentBack = pending ? null : latestSentBack(revisions);
  const showSentBack = sentBack && (sentBack.authorId === user.id || can(user, "solutions", "edit"));
  const compare = versions.find((v) => String(v.version) === sp.version);
  const canApprove = can(user, "solutions", "approve");
  const canEdit = canEditSolution(user.id, can(user, "solutions", "edit"), solution);

  return (
    <RecordScreen
      actions={
        <>
          <ButtonLink href="/solutions" variant="ghost" className="-ml-2 px-2">
            <ChevronLeft className="h-4 w-4" aria-hidden /> Solutions
          </ButtonLink>
          {canEdit ? (
            <ButtonLink href={`/solutions/${number}/edit`} variant="secondary">
              Edit
            </ButtonLink>
          ) : null}
          {can(user, "solutions", "delete") ? (
            solution.isDeleted ? (
              <ConfirmButton action={restore.bind(null, solution.id)} label="Restore" />
            ) : (
              <ConfirmButton action={trash.bind(null, solution.id)} label="Move to trash" variant="ghost" confirm="Move this solution to the trash?" />
            )
          ) : null}
        </>
      }
      icon={<BookOpen className="h-5 w-5" aria-hidden />}
      reference={solutionRef(solution.number)}
      title={solution.title}
      badges={
        <>
            <Badge color={badge.color}>{badge.label}</Badge>
            <Badge>{solution.isPublic ? "Public" : "Internal"}</Badge>
            {solution.isDeleted ? <Badge color="#dc2626">In trash</Badge> : null}
            {solution.expiresAt && solution.expiresAt <= now ? <Badge color="#94a3b8">Expired</Badge> : null}
            {solution.reviewAt && solution.reviewAt <= now ? <Badge color="#d97706">Review due</Badge> : null}
        </>
      }
      meta={
        <>
            {topic ? `${topic.path} · ` : ""}by {solution.author?.name ?? "unknown"} · updated {formatDateTime(solution.updatedAt)}
            {solution.approvedBy ? ` · approved by ${solution.approvedBy.name}` : ""}
        </>
      }
    >

      {solution.status === "REJECTED" && solution.reviewComment ? (
        <p className="rounded-md bg-red-50 px-3 py-2 text-sm text-red-800">Sent back: {solution.reviewComment}</p>
      ) : null}

      <Card className="p-5">
        {/* Plain text only: never rendered as HTML. */}
        <div className="text-sm leading-relaxed whitespace-pre-wrap">{solution.content}</div>
        <RecordFieldValues module="SOLUTION" values={solution.customFields} />
        {solution.attachments.length ? (
          <ul className="mt-4 flex flex-wrap gap-2 text-xs">
            {solution.attachments.map((a) => (
              <li key={a.id}>
                <a href={`/attachments/${a.id}`} className="rounded border border-slate-200 bg-white px-2 py-0.5 text-indigo-700 hover:underline">
                  {a.fileName}
                </a>
              </li>
            ))}
          </ul>
        ) : null}
        {solution.internalComments ? (
          <div className="mt-4 rounded-md bg-amber-50 p-3 text-sm">
            <div className="mb-1 font-medium text-amber-900">Internal comments (technicians only)</div>
            <p className="whitespace-pre-wrap text-amber-900">{solution.internalComments}</p>
          </div>
        ) : null}
        {solution.keywords.length ? <p className="mt-4 text-xs text-slate-500">Keywords: {solution.keywords.join(", ")}</p> : null}
      </Card>

      {sp.restored ? (
        <p role="status" className="rounded-md bg-green-50 px-3 py-2 text-sm text-green-800">
          {sp.restored === "pending" ? "The earlier version was proposed as changes and is waiting for approval." : "The earlier version is published again."}
        </p>
      ) : null}

      {showSentBack ? (
        <p className="rounded-md bg-red-50 px-3 py-2 text-sm text-red-800">
          Proposed changes by {sentBack.author?.name ?? "unknown"} were sent back: {sentBack.reviewComment}
          {sentBack.authorId === user.id ? " Editing the article starts from your proposed text." : ""}
        </p>
      ) : null}

      {pending ? (
        <Card className="space-y-3 border-amber-200 p-4">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div>
              <h2 className="text-sm font-semibold">Proposed changes waiting for approval</h2>
              <p className="text-xs text-slate-500">
                by {pending.author?.name ?? "unknown"} · {formatDateTime(pending.createdAt)}
                {pending.note ? ` · ${pending.note}` : ""} · the published text above stays live until these are approved
              </p>
            </div>
            {(pending.authorId === user.id || canApprove) && !solution.isDeleted ? (
              <ConfirmButton action={withdrawRevisionAction.bind(null, pending.id)} label="Withdraw changes" variant="ghost" confirm="Withdraw these proposed changes?" />
            ) : null}
          </div>
          <MetaChanges changes={metaChanges(solution, pending, topicPath)} />
          <DiffView before={solution.content} after={pending.content} beforeLabel="Published text" afterLabel="Proposed text" />
          {canApprove && !solution.isDeleted ? (
            <ActionForm action={decideRevisionAction.bind(null, pending.id)} submitLabel="Submit review" className="grid gap-3 sm:grid-cols-[12rem_1fr]">
              <Field label="Decision" name="decision" id="revision-decision">
                <Select
                  id="revision-decision"
                  name="decision"
                  options={[
                    { value: "APPROVED", label: "Approve and publish" },
                    { value: "REJECTED", label: "Send back" },
                  ]}
                  defaultValue="APPROVED"
                />
              </Field>
              <Field label="Comment" name="comment" id="revision-comment">
                <Textarea id="revision-comment" name="comment" rows={2} />
                <FieldError name="comment" />
              </Field>
            </ActionForm>
          ) : null}
        </Card>
      ) : null}

      {compare ? (
        <Card className="space-y-3 p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-sm font-semibold">
              Version {compare.version} compared with the published text
            </h2>
            <Link href={`/solutions/${number}`} className="text-sm text-indigo-700 hover:underline">
              Close comparison
            </Link>
          </div>
          <MetaChanges changes={metaChanges(compare, solution, topicPath)} />
          <DiffView before={compare.content} after={solution.content} beforeLabel={`Version ${compare.version}`} afterLabel="Published text" />
        </Card>
      ) : null}

      {solution.status === "PENDING_APPROVAL" && canApprove && !solution.isDeleted ? (
        <Card className="p-4">
          <h2 className="mb-2 text-sm font-semibold">Review</h2>
          <ActionForm action={decide.bind(null, solution.id)} submitLabel="Submit review" className="grid gap-3 sm:grid-cols-[12rem_1fr]">
            <Field label="Decision" name="decision">
              <Select
                name="decision"
                options={[
                  { value: "APPROVED", label: "Approve and publish" },
                  { value: "REJECTED", label: "Send back" },
                ]}
                defaultValue="APPROVED"
              />
            </Field>
            <Field label="Comment" name="comment">
              <Textarea name="comment" rows={2} />
              <FieldError name="comment" />
            </Field>
          </ActionForm>
        </Card>
      ) : null}

      <div className="grid gap-4 sm:grid-cols-3">
        <Card className="p-4 text-sm">
          <div className="text-xs text-slate-500">Views</div>
          <div className="text-2xl font-semibold tabular-nums">{solution.views}</div>
        </Card>
        <Card className="p-4 text-sm">
          <div className="text-xs text-slate-500">Found it helpful</div>
          <div className="text-2xl font-semibold tabular-nums">
            {solution.helpfulCount} <span className="text-sm font-normal text-slate-500">/ {solution.helpfulCount + solution.unhelpfulCount} votes</span>
          </div>
        </Card>
        <Card className="p-4 text-sm">
          <div className="text-xs text-slate-500">Review by</div>
          <div>{solution.reviewAt ? formatDateTime(solution.reviewAt) : "—"}</div>
          <div className="mt-1 text-xs text-slate-500">Expires</div>
          <div>{solution.expiresAt ? formatDateTime(solution.expiresAt) : "Never"}</div>
        </Card>
      </div>

      {versions.length ? (
        <Card className="p-4">
          <h2 className="mb-2 text-sm font-semibold">Versions</h2>
          <ul className="divide-y divide-slate-100 text-sm">
            {versions.map((v) => (
              <li key={v.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                <div>
                  <span className="font-medium">Version {v.version}</span>
                  {v.version === latest ? <span className="ml-2 text-xs text-green-700">published</span> : null}
                  <span className="ml-2 text-xs text-slate-500">
                    {formatDateTime(v.decidedAt ?? v.createdAt)} · by {v.author?.name ?? "unknown"}
                    {v.decidedBy && v.decidedBy.name !== v.author?.name ? ` · approved by ${v.decidedBy.name}` : ""}
                    {v.note ? ` · ${v.note}` : ""}
                  </span>
                </div>
                {v.version !== latest ? (
                  <div className="flex items-center gap-2">
                    <Link href={`/solutions/${number}?version=${v.version}`} className="text-indigo-700 hover:underline">
                      Compare
                    </Link>
                    {canEdit ? (
                      <ConfirmButton
                        action={restoreVersionAction.bind(null, solution.id, v.version!)}
                        label="Restore"
                        variant="ghost"
                        confirm={canApprove ? `Publish the text of version ${v.version} again?` : `Propose the text of version ${v.version} for approval?`}
                      />
                    ) : null}
                  </div>
                ) : null}
              </li>
            ))}
          </ul>
          <p className="mt-2 text-xs text-slate-500">Attachments and review dates are not part of versions.</p>
        </Card>
      ) : null}

      {solution.requests.length ? (
        <Card className="p-4">
          <h2 className="mb-2 text-sm font-semibold">Linked requests</h2>
          <ul className="space-y-1 text-sm">
            {solution.requests.map((r) => (
              <li key={r.requestId}>
                <Link href={`/requests/${r.request.number}`} className="text-indigo-700 hover:underline">
                  {formatRef(r.request, settings)}
                </Link>{" "}
                {r.request.subject} <span className="text-xs text-slate-400">({r.relation === "CREATED" ? "written from" : "used to resolve"})</span>
              </li>
            ))}
          </ul>
        </Card>
      ) : null}
    </RecordScreen>
  );
}
