import { RecordFieldValues } from "@/components/record-field-inputs";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ActionForm, ConfirmButton, FieldError } from "@/components/action-form";
import { Badge, Card, Field, Input, Select, Textarea } from "@/components/ui";
import { ActionGroup, ActionsMenu, BackButton, groupItem, MetaField, ModuleIcon, PropertiesPanel, PropRow, RecordScreen, RecordTabs } from "@/components/screens";
import { SolutionComments } from "@/components/solution-comments";
import { HistoryTab } from "@/components/work-tabs";
import { can, requireUser } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { formatRef } from "@/lib/requests/ref";
import { getSetting } from "@/lib/settings";
import { STATUS_BADGE } from "@/lib/solutions/labels";
import { canEditSolution, latestSentBack, recordView, solutionRef, sharedWith } from "@/lib/solutions/service";
import { loadTopicTree } from "@/lib/solutions/topics";
import { formatDateTime } from "@/lib/time";
import { decide, decideRevisionAction, forwardSolutionAction, restore, restoreVersionAction, trash, withdrawRevisionAction } from "../actions";
import { forwardDraft } from "@/lib/solutions/forward";
import { DiffView, MetaChanges } from "@/components/diff-view";
import { recordNumber } from "@/lib/record-number";
import { trackView } from "@/lib/recent";
import { FileDrop } from "@/components/file-drop";
import { RichText } from "@/components/rich-text";

type Snap = { title: string; keywords: string[]; topicId: string | null; isPublic: boolean };

const SOLUTION_TABS = [
  ["comments", "Comments"],
  ["keywords", "Keywords"],
  ["associations", "Associations"],
  ["history", "History"],
] as const;

const HISTORY_LABELS: Record<string, string> = {
  "solution.created": "Solution created",
  "solution.updated": "Updated",
  "solution.approved": "Approved",
  "solution.rejected": "Sent back",
  "solution.revision.proposed": "Changes proposed",
  "solution.revision.approved": "Changes approved",
  "solution.revision.rejected": "Changes sent back",
  "solution.revision.withdrawn": "Changes withdrawn",
  "solution.trashed": "Moved to trash",
  "solution.forwarded": "Forwarded",
  "solution.restored": "Restored from trash",
  "solution.shared": "Sharing changed",
  "solution.moved": "Topic changed",
  "attachment.added": "File attached",
  "attachment.removed": "Attachment removed",
};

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
  const kb = await getSetting("solutions");
  const solPrefix = kb.prefix;
  const sp = await searchParams;
  const number = recordNumber((await params).number) ?? 0;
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
  // Phase 405: in the header's Recent menu, once the page's own checks have let the person in.
  if (!solution.isDeleted) await trackView(user.id, "Solution", solution.id);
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
  const canDelete = can(user, "solutions", "delete");
  const restoreHere = canDelete && solution.isDeleted;
  const tab = SOLUTION_TABS.some(([k]) => k === sp.tab) ? String(sp.tab) : "comments";
  // Forward (the reference's): technicians, on a solution not in the trash.
  const canForward = user.userType === "TECHNICIAN" && !solution.isDeleted;
  const forward = canForward && sp.compose === "forward" ? await forwardDraft(solution.id, user.name) : null;

  return (
    <RecordScreen
      actions={
        <>
          <BackButton href="/solutions" label="solutions" />
          <ActionGroup>
            {canEdit ? (
              <Link href={`/solutions/${number}/edit`} className={groupItem}>
                Edit
              </Link>
            ) : null}
            {restoreHere ? <ConfirmButton action={restore.bind(null, solution.id)} label="Restore" variant="group" /> : null}
            {canForward ? (
              <Link href={`/solutions/${number}?compose=forward#forward`} className={groupItem}>
                Forward
              </Link>
            ) : null}
            <Link href={`/print/solutions/${number}`} target="_blank" className={groupItem}>
              Print
            </Link>
          </ActionGroup>
        </>
      }
      menu={
        canDelete && !solution.isDeleted ? (
          <ActionsMenu>
            <ConfirmButton action={trash.bind(null, solution.id)} label="Move to trash" variant="menu" confirm="Move this solution to the trash?" />
          </ActionsMenu>
        ) : null
      }
      icon={<ModuleIcon module="solution" size="lg" />}
      reference={solutionRef(solution.number, solPrefix)}
      title={solution.title}
      badges={
        <>
          {solution.isDeleted ? <Badge color="#dc2626">In trash</Badge> : null}
          {solution.expiresAt && solution.expiresAt <= now ? <Badge color="#94a3b8">Expired</Badge> : null}
          {solution.reviewAt && solution.reviewAt <= now ? <Badge color="#d97706">Review due</Badge> : null}
        </>
      }
      meta={<MetaField label="Updated">{formatDateTime(solution.updatedAt)}</MetaField>}
      aside={
        <PropertiesPanel>
          <PropRow label="Solution ID">{solutionRef(solution.number, solPrefix)}</PropRow>
          <PropRow label="Status">
            <Badge color={badge.color} shape="square">
              {badge.label}
            </Badge>
          </PropRow>
          <PropRow label="Visibility">{solution.isPublic ? "Public" : "Internal"}</PropRow>
          <PropRow label="Topic">{topic?.path}</PropRow>
          <PropRow label="Author">{solution.author?.name ?? "unknown"}</PropRow>
          <PropRow label="Approved by">{solution.approvedBy?.name}</PropRow>
          <PropRow label="Views">
            <span className="tabular-nums">{solution.views}</span>
          </PropRow>
          <PropRow label="Found it helpful">
            <span className="tabular-nums">{solution.helpfulCount}</span>{" "}
            <span className="font-normal text-sd-muted">/ {solution.helpfulCount + solution.unhelpfulCount} votes</span>
          </PropRow>
          <PropRow label="Review by">{solution.reviewAt ? formatDateTime(solution.reviewAt) : null}</PropRow>
          <PropRow label="Expires">{solution.expiresAt ? formatDateTime(solution.expiresAt) : "Never"}</PropRow>
        </PropertiesPanel>
      }
    >

      {forward ? (
        <Card className="p-4" id="forward">
          <h2 className="mb-2 text-sm font-semibold">Forward</h2>
          <ActionForm action={forwardSolutionAction.bind(null, solution.id)} submitLabel="Send" className="space-y-3">
            <div className="grid gap-3 sm:grid-cols-3">
              <Field label="To" name="to" id="fwd-to" hint="Separate addresses with commas.">
                <Input name="to" id="fwd-to" />
                <FieldError name="to" />
              </Field>
              <Field label="Cc" name="cc" id="fwd-cc">
                <Input name="cc" id="fwd-cc" />
                <FieldError name="cc" />
              </Field>
              <Field label="Bcc" name="bcc" id="fwd-bcc">
                <Input name="bcc" id="fwd-bcc" />
                <FieldError name="bcc" />
              </Field>
            </div>
            <Field label="Subject" name="subject" id="fwd-subject">
              <Input name="subject" id="fwd-subject" defaultValue={forward.subject} />
              <FieldError name="subject" />
            </Field>
            <Field label="Message" name="body" id="fwd-body">
              <Textarea name="body" id="fwd-body" rows={8} defaultValue={forward.body} />
              <FieldError name="body" />
            </Field>
            <Field label="Attachments" name="files" id="fwd-files">
              <FileDrop id="fwd-files" />
              <FieldError name="files" />
            </Field>
          </ActionForm>
        </Card>
      ) : null}

      {solution.status === "REJECTED" && solution.reviewComment ? (
        <p className="rounded-md bg-red-50 px-3 py-2 text-sm text-red-800">Sent back: {solution.reviewComment}</p>
      ) : null}

      <Card className="p-5">
        {/* Plain text only: never rendered as HTML. */}
        <RichText html={solution.contentHtml} text={solution.content} className="text-sm leading-relaxed" />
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
              <Field label="Review comment" name="comment" id="revision-comment">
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
            <Field label="Review comment" name="comment" id="review-comment">
              <Textarea id="review-comment" name="comment" rows={2} />
              <FieldError name="comment" />
            </Field>
          </ActionForm>
        </Card>
      ) : null}

      {kb.versioning && versions.length ? (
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

      {/* The reference's tabs under the article. */}
      <RecordTabs tabs={SOLUTION_TABS.map(([key, label]) => ({ key, label, href: `/solutions/${number}?tab=${key}` }))} current={tab} />
      {tab === "keywords" ? (
        solution.keywords.length ? (
          <ul className="flex flex-wrap gap-2">
            {solution.keywords.map((k) => (
              <li key={k} className="rounded-full border border-sd-border bg-slate-50 px-2.5 py-0.5 text-[0.8667rem] text-sd-text">
                {k}
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-[0.8667rem] text-sd-muted">No keywords.</p>
        )
      ) : tab === "associations" ? (
        <div>
          <h2 className="mb-2 text-[0.8667rem] font-semibold text-sd-title">Referred in requests</h2>
          {solution.requests.length ? (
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
          ) : (
            <p className="text-[0.8667rem] text-sd-muted">No request refers to this solution.</p>
          )}
        </div>
      ) : tab === "history" ? (
        <HistoryTab entity={{ type: "Solution", id: solution.id }} labels={HISTORY_LABELS} />
      ) : (
        <SolutionComments solutionId={solution.id} user={user} where="console" view={sp.view === "private" ? "private" : "all"} viewHref={(v) => `/solutions/${number}?tab=comments&view=${v}`} />
      )}
    </RecordScreen>
  );
}
