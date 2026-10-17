import Link from "next/link";
import { notFound } from "next/navigation";
import { ActionForm, ConfirmButton, FieldError } from "@/components/action-form";
import { Badge, ButtonLink, Card, Field, Select, Textarea } from "@/components/ui";
import { can, requireUser } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { formatRef } from "@/lib/requests/ref";
import { getSetting } from "@/lib/settings";
import { STATUS_BADGE } from "@/lib/solutions/labels";
import { canEditSolution, recordView, solutionRef } from "@/lib/solutions/service";
import { loadTopicTree } from "@/lib/solutions/topics";
import { formatDateTime } from "@/lib/time";
import { decide, restore, trash } from "../actions";

export default async function SolutionPage({ params }: PageProps<"/solutions/[number]">) {
  const user = await requireUser();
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
  if (!solution.isDeleted) await recordView(solution.id);
  const [tree, settings] = await Promise.all([loadTopicTree(), getSetting("requests")]);
  const topic = tree.find((t) => t.id === solution.topicId);
  const badge = STATUS_BADGE[solution.status];
  const now = new Date();

  return (
    <div className="max-w-4xl space-y-5">
      <Link href="/solutions" className="text-sm text-indigo-700 hover:underline">
        ← Solutions
      </Link>
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <div className="flex flex-wrap items-center gap-2 text-sm text-slate-500">
            <span>{solutionRef(solution.number)}</span>
            <Badge color={badge.color}>{badge.label}</Badge>
            <Badge>{solution.isPublic ? "Public" : "Internal"}</Badge>
            {solution.isDeleted ? <Badge color="#dc2626">In trash</Badge> : null}
            {solution.expiresAt && solution.expiresAt <= now ? <Badge color="#94a3b8">Expired</Badge> : null}
            {solution.reviewAt && solution.reviewAt <= now ? <Badge color="#d97706">Review due</Badge> : null}
          </div>
          <h1 className="mt-1 text-xl font-semibold">{solution.title}</h1>
          <p className="text-sm text-slate-500">
            {topic ? `${topic.path} · ` : ""}by {solution.author?.name ?? "unknown"} · updated {formatDateTime(solution.updatedAt)}
            {solution.approvedBy ? ` · approved by ${solution.approvedBy.name}` : ""}
          </p>
        </div>
        <div className="flex gap-2">
          {canEditSolution(user.id, can(user, "solutions", "edit"), solution) ? (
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
        </div>
      </div>

      {solution.status === "REJECTED" && solution.reviewComment ? (
        <p className="rounded-md bg-red-50 px-3 py-2 text-sm text-red-800">Sent back: {solution.reviewComment}</p>
      ) : null}

      <Card className="p-5">
        {/* Plain text only: never rendered as HTML. */}
        <div className="text-sm leading-relaxed whitespace-pre-wrap">{solution.content}</div>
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
        {solution.keywords.length ? <p className="mt-4 text-xs text-slate-500">Keywords: {solution.keywords.join(", ")}</p> : null}
      </Card>

      {solution.status === "PENDING_APPROVAL" && can(user, "solutions", "approve") && !solution.isDeleted ? (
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
    </div>
  );
}
