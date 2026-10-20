// Below an announcement: Follow / Following, and its comments with replies, as in the
// reference. Comments are plain text. Technicians choose whether requesters see a comment
// (the lock); requesters' own comments stay with the desk until a technician shows them.
import { Lock, LockOpen, Reply } from "lucide-react";
import { ActionForm, ConfirmButton, FieldError } from "@/components/action-form";
import { Checkbox, Field, Textarea } from "@/components/ui";
import { addAnnouncementCommentAction, commentShownAction, deleteAnnouncementCommentAction, editAnnouncementCommentAction, followAnnouncementAction } from "@/app/announcement-actions";
import { commentsFor } from "@/lib/announcement-discussion";
import { readsAsPortal, type AnnouncementReader, type Audience } from "@/lib/announcements";
import { formatDateTime } from "@/lib/time";

/** The Follow / Following button for the announcement's header. */
export function FollowButton({ id, where, following }: { id: string; where: Audience; following: boolean }) {
  return following ? (
    <ConfirmButton
      action={followAnnouncementAction.bind(null, id, where, false)}
      label="Following"
      ariaLabel="Following: stop following this announcement"
      confirm="If you unfollow this announcement, you will no longer get updates or notifications about it. Continue?"
    />
  ) : (
    <ConfirmButton action={followAnnouncementAction.bind(null, id, where, true)} label="Follow" />
  );
}

function CommentForm({ action, idPrefix, tech, submitLabel, body = "", shown = false }: { action: Parameters<typeof ActionForm>[0]["action"]; idPrefix: string; tech: boolean; submitLabel: string; body?: string; shown?: boolean }) {
  return (
    <ActionForm action={action} submitLabel={submitLabel} className="space-y-2">
      <Field label="Comment" name="body" id={`${idPrefix}-body`}>
        <Textarea id={`${idPrefix}-body`} name="body" rows={3} maxLength={5000} defaultValue={body} placeholder="Type your comment here..." />
        <FieldError name="body" />
      </Field>
      {tech ? <Checkbox name="showToRequester" label="Show this comment to requesters" defaultChecked={shown} /> : null}
    </ActionForm>
  );
}

const linkish = "h-auto! min-h-0! px-1.5! py-0.5! text-[0.8rem]! font-normal! text-slate-600! hover:bg-slate-100!";

type Comment = Awaited<ReturnType<typeof commentsFor>>[number];
type Entry = Omit<Comment, "replies">;

export async function AnnouncementDiscussion({ id, reader, where, canModerate }: { id: string; reader: AnnouncementReader; where: Audience; canModerate: boolean }) {
  const tech = !readsAsPortal(reader, where);
  const comments = await commentsFor(id, reader, where);
  const total = comments.reduce((n, c) => n + 1 + c.replies.length, 0);

  const entry = (c: Entry, parentId: string | null) => {
    const mayChange = c.authorId === reader.id || canModerate;
    return (
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-x-2 text-[0.8rem] text-sd-muted">
          <span className="font-medium text-indigo-700">{c.author?.name ?? "Former user"}</span>
          <span>{formatDateTime(c.createdAt)}</span>
          {c.editedAt ? <span>(edited)</span> : null}
          {tech ? (
            c.showToRequester ? (
              <span className="inline-flex items-center gap-1 text-sky-700">
                <LockOpen className="h-3.5 w-3.5" aria-hidden />
                Shown to requesters
              </span>
            ) : (
              <span className="inline-flex items-center gap-1 text-red-700">
                <Lock className="h-3.5 w-3.5" aria-hidden />
                Technicians only
              </span>
            )
          ) : null}
        </div>
        <p className="mt-0.5 whitespace-pre-wrap break-words text-[0.8667rem] text-sd-text">{c.body}</p>
        <div className="mt-1 flex flex-wrap items-center gap-1">
          <details className="group">
            <summary className="inline-flex cursor-pointer list-none items-center gap-1 rounded px-1.5 py-0.5 text-[0.8rem] text-slate-600 hover:bg-slate-100">
              <Reply className="h-3.5 w-3.5" aria-hidden />
              Reply
            </summary>
            <div className="mt-2 w-[min(32rem,80vw)]">
              <CommentForm action={addAnnouncementCommentAction.bind(null, id, where, parentId ?? c.id)} idPrefix={`reply-${c.id}`} tech={tech} submitLabel="Add reply" shown={c.showToRequester} />
            </div>
          </details>
          {mayChange ? (
            <>
              <details>
                <summary className="cursor-pointer list-none rounded px-1.5 py-0.5 text-[0.8rem] text-slate-600 hover:bg-slate-100">Edit</summary>
                <div className="mt-2 w-[min(32rem,80vw)]">
                  <CommentForm action={editAnnouncementCommentAction.bind(null, c.id, where)} idPrefix={`edit-${c.id}`} tech={tech} submitLabel="Update" body={c.body} shown={c.showToRequester} />
                </div>
              </details>
              <ConfirmButton
                action={deleteAnnouncementCommentAction.bind(null, c.id)}
                label="Delete"
                variant="ghost"
                className={linkish}
                ariaLabel="Delete this comment"
                confirm={parentId ? "Delete this reply?" : "Deleting a comment also deletes its replies. Delete it?"}
              />
              {tech ? (
                <ConfirmButton
                  action={commentShownAction.bind(null, c.id, where, !c.showToRequester)}
                  label={c.showToRequester ? "Hide from requesters" : "Show to requesters"}
                  variant="ghost"
                  className={linkish}
                />
              ) : null}
            </>
          ) : null}
        </div>
      </div>
    );
  };

  const initials = (name: string | undefined) =>
    (name ?? "?")
      .split(/\s+/)
      .slice(0, 2)
      .map((p) => p[0]?.toUpperCase() ?? "")
      .join("");

  return (
    <section aria-labelledby="announcement-comments" className="mt-6 border-t border-sd-border pt-4">
      <h2 id="announcement-comments" className="text-[0.9333rem] font-semibold text-sd-title">
        Comments {total ? <span className="font-normal text-sd-muted">({total})</span> : null}
      </h2>
      <div className="mt-2 rounded-md border border-sd-border bg-white p-3">
        <CommentForm action={addAnnouncementCommentAction.bind(null, id, where, null)} idPrefix="new-comment" tech={tech} submitLabel="Add comment" />
      </div>
      {comments.length === 0 ? (
        <p className="mt-4 text-center text-[0.8667rem] text-sd-muted">No comments yet.</p>
      ) : (
        <ol className="mt-3 space-y-3">
          {comments.map((c) => (
            <li key={c.id} className="rounded-md border border-sd-border bg-white p-3">
              <div className="flex gap-3">
                <span aria-hidden className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-slate-100 text-[0.7333rem] font-medium text-slate-600">
                  {initials(c.author?.name)}
                </span>
                {entry(c, null)}
              </div>
              {c.replies.length ? (
                <ol className="mt-3 space-y-3 border-l-2 border-slate-100 pl-4 sm:ml-11">
                  {c.replies.map((r) => (
                    <li key={r.id} className="flex gap-3">
                      <span aria-hidden className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-slate-100 text-[0.7333rem] font-medium text-slate-600">
                        {initials(r.author?.name)}
                      </span>
                      {entry(r, c.id)}
                    </li>
                  ))}
                </ol>
              ) : null}
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}
