import { ActionForm, FieldError } from "@/components/action-form";
import { TemplatePicker } from "@/components/template-picker";
import { Card, Field, Input } from "@/components/ui";
import type { FilledTemplate } from "@/lib/requests/response-templates";
import { db } from "@/lib/db";
import { formatDateTime } from "@/lib/time";
import { postComment } from "../actions";
import type { RequestDetail } from "../detail-data";
import { ComposerKind } from "./composer-kind";

const KIND_STYLE = {
  REPLY: { label: "Reply", className: "border-indigo-200 bg-indigo-50/40" },
  REQUESTER_MESSAGE: { label: "From requester", className: "border-sky-200 bg-sky-50/40" },
  NOTE: { label: "Note", className: "border-amber-200 bg-amber-50/40" },
} as const;

export async function ConversationsTab({
  request,
  canReply,
  notePublicByDefault,
  timeZone,
  templates = [],
}: {
  request: RequestDetail;
  canReply: boolean;
  notePublicByDefault: boolean;
  timeZone?: string;
  templates?: FilledTemplate[];
}) {
  const comments = await db.requestComment.findMany({
    where: { requestId: request.id },
    orderBy: { createdAt: "asc" },
    include: { author: { select: { name: true } }, attachments: true },
  });

  return (
    <div className="space-y-4">
      <Card className="p-4">
        <div className="mb-2 text-xs text-slate-500">
          Description · {request.requester.name} · {formatDateTime(request.createdAt, timeZone)}
        </div>
        {/* Plain text only: request content is never rendered as HTML. */}
        <div className="text-sm whitespace-pre-wrap">{request.description || <span className="text-slate-400">No description.</span>}</div>
      </Card>

      {comments.map((c) => {
        const style = KIND_STYLE[c.kind];
        return (
          <div key={c.id} className={`rounded-lg border p-4 ${style.className}`}>
            <div className="mb-2 flex flex-wrap items-center gap-2 text-xs text-slate-500">
              <span className="font-medium text-slate-700">{c.author?.name ?? c.authorEmail ?? "Unknown"}</span>
              <span>{style.label}</span>
              {c.kind === "NOTE" ? <span>{c.isPublic ? "· visible to requester" : "· internal"}</span> : null}
              {c.emailMessageId ? <span>· by email</span> : null}
              <span>· {formatDateTime(c.createdAt, timeZone)}</span>
              {c.ccAddresses.length ? <span>· cc {c.ccAddresses.join(", ")}</span> : null}
            </div>
            <div className="text-sm whitespace-pre-wrap">{c.body}</div>
            {c.attachments.length ? (
              <ul className="mt-2 flex flex-wrap gap-2 text-xs">
                {c.attachments.map((a) => (
                  <li key={a.id}>
                    <a href={`/attachments/${a.id}`} className="rounded border border-slate-200 bg-white px-2 py-0.5 text-indigo-700 hover:underline">
                      {a.fileName}
                    </a>
                  </li>
                ))}
              </ul>
            ) : null}
          </div>
        );
      })}

      <Card id="composer" className="p-4">
        <ActionForm action={postComment.bind(null, request.id)} submitLabel="Send" className="space-y-3">
          <ComposerKind canReply={canReply} notePublicByDefault={notePublicByDefault} />
          <TemplatePicker target="body" templates={templates} label="Insert reply template" />
          <Field label="Message" name="body">
            <textarea id="body" name="body" rows={5} className="mt-1 block w-full rounded-md border border-slate-300 px-3 py-2 text-sm" />
            <FieldError name="body" />
          </Field>
          <Field label="Attachments" name="files">
            <input id="files" name="files" type="file" multiple className="mt-1 block text-sm" />
            <FieldError name="files" />
          </Field>
          {canReply ? (
            <Field label="CC (replies only)" name="cc">
              <Input name="cc" placeholder="Extra addresses, comma separated" />
              <FieldError name="cc" />
            </Field>
          ) : null}
        </ActionForm>
      </Card>
    </div>
  );
}
