// A comment thread as the reference shows it under announcements and solutions: a box for a
// new comment, then the comments with one level of replies, each with Reply, and Edit, Delete
// and the requester lock for whoever may change it. Comments are plain text. The caller
// supplies the comments it may show and the bound actions.
import type { ReactNode } from "react";
import { Lock, LockOpen, Reply } from "lucide-react";
import { ActionForm, ConfirmButton, FieldError } from "@/components/action-form";
import { Avatar } from "@/components/avatar";
import { Checkbox, Field, Textarea } from "@/components/ui";
import { avatarSrc } from "@/lib/avatar";
import type { FormState } from "@/lib/form";
import { formatDateTime } from "@/lib/time";

type FormAction = (state: FormState, formData: FormData) => Promise<FormState>;
type ButtonAction = () => Promise<FormState>;

export type ThreadComment = {
  id: string;
  authorId: string | null;
  /** With `id` and `avatarVersion` the author's profile picture shows (Phase 360); without, their initials. */
  author: { name: string; id?: string; avatarVersion?: string | null } | null;
  body: string;
  showToRequester: boolean;
  createdAt: Date;
  editedAt: Date | null;
  replies?: ThreadComment[];
};

export type ThreadActions = {
  add: (parentId: string | null) => FormAction;
  edit: (commentId: string) => FormAction;
  remove: (commentId: string) => ButtonAction;
  shown: (commentId: string, show: boolean) => ButtonAction;
};

function CommentForm({ action, idPrefix, tech, submitLabel, body = "", shown = false }: { action: FormAction; idPrefix: string; tech: boolean; submitLabel: string; body?: string; shown?: boolean }) {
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

/** The author's picture, when the caller read what it takes to find it. */
const pictureOf = (author: ThreadComment["author"]) => (author?.id ? avatarSrc({ id: author.id, avatarVersion: author.avatarVersion }) : null);

export function CommentThread({
  headingId,
  comments,
  readerId,
  tech,
  canModerate,
  canWrite = true,
  actions,
  toolbar,
  emptyText = "No comments yet.",
}: {
  headingId: string;
  comments: ThreadComment[];
  readerId: string;
  /** Technicians see who may read each comment and set it. */
  tech: boolean;
  /** May edit and delete anyone's comments. */
  canModerate: boolean;
  /** False hides the comment and reply forms (and editing one's own). */
  canWrite?: boolean;
  actions: ThreadActions;
  /** Beside the heading, such as a view picker. */
  toolbar?: ReactNode;
  emptyText?: string;
}) {
  const total = comments.reduce((n, c) => n + 1 + (c.replies?.length ?? 0), 0);

  const entry = (c: ThreadComment, parentId: string | null) => {
    const mayChange = canWrite && (c.authorId === readerId || canModerate);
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
          {canWrite ? (
            <details className="group">
              <summary className="inline-flex cursor-pointer list-none items-center gap-1 rounded px-1.5 py-0.5 text-[0.8rem] text-slate-600 hover:bg-slate-100">
                <Reply className="h-3.5 w-3.5" aria-hidden />
                Reply
              </summary>
              <div className="mt-2 w-[min(32rem,80vw)]">
                <CommentForm action={actions.add(parentId ?? c.id)} idPrefix={`reply-${c.id}`} tech={tech} submitLabel="Add reply" shown={c.showToRequester} />
              </div>
            </details>
          ) : null}
          {mayChange ? (
            <>
              <details>
                <summary className="cursor-pointer list-none rounded px-1.5 py-0.5 text-[0.8rem] text-slate-600 hover:bg-slate-100">Edit</summary>
                <div className="mt-2 w-[min(32rem,80vw)]">
                  <CommentForm action={actions.edit(c.id)} idPrefix={`edit-${c.id}`} tech={tech} submitLabel="Update" body={c.body} shown={c.showToRequester} />
                </div>
              </details>
              <ConfirmButton
                action={actions.remove(c.id)}
                label="Delete"
                variant="ghost"
                className={linkish}
                ariaLabel="Delete this comment"
                confirm={parentId ? "Delete this reply?" : "Deleting a comment also deletes its replies. Delete it?"}
              />
              {tech ? <ConfirmButton action={actions.shown(c.id, !c.showToRequester)} label={c.showToRequester ? "Hide from requesters" : "Show to requesters"} variant="ghost" className={linkish} /> : null}
            </>
          ) : null}
        </div>
      </div>
    );
  };

  return (
    <section aria-labelledby={headingId} className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 id={headingId} className="text-[0.9333rem] font-semibold text-sd-title">
          Comments {total ? <span className="font-normal text-sd-muted">({total})</span> : null}
        </h2>
        {toolbar}
      </div>
      {canWrite ? (
        <div className="rounded-md border border-sd-border bg-white p-3">
          <CommentForm action={actions.add(null)} idPrefix="new-comment" tech={tech} submitLabel="Add comment" />
        </div>
      ) : null}
      {comments.length === 0 ? (
        <p className="mt-4 text-center text-[0.8667rem] text-sd-muted">{emptyText}</p>
      ) : (
        <ol className="space-y-3">
          {comments.map((c) => (
            <li key={c.id} className="rounded-md border border-sd-border bg-white p-3">
              <div className="flex gap-3">
                <Avatar name={c.author?.name} src={pictureOf(c.author)} className="h-8 w-8 bg-slate-100 text-[0.7333rem] font-medium text-slate-600" />
                {entry(c, null)}
              </div>
              {c.replies?.length ? (
                <ol className="mt-3 space-y-3 border-l-2 border-slate-100 pl-4 sm:ml-11">
                  {c.replies.map((r) => (
                    <li key={r.id} className="flex gap-3">
                      <Avatar name={r.author?.name} src={pictureOf(r.author)} className="h-7 w-7 bg-slate-100 text-[0.7333rem] font-medium text-slate-600" />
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
