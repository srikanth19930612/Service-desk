import Link from "next/link";
import { notFound } from "next/navigation";
import { ActionForm, ConfirmButton, FieldError } from "@/components/action-form";
import { ChatPanel } from "@/components/chat-panel";
import { Card, Field, Input, PageHeader } from "@/components/ui";
import { requireUser } from "@/lib/auth/session";
import { acceptChatAction, chatToExistingAction, chatToRequestAction, endChatAction } from "@/lib/chat/actions";
import { CHAT_MESSAGE_MAX, CHAT_POLL_MS, chatAccess, chatUpdate } from "@/lib/chat/service";
import { db } from "@/lib/db";
import { filledChatReplies } from "@/lib/requests/response-templates";
import { getSetting } from "@/lib/settings";

/** Phase 345: one chat, for the representative in it (or one who may pick it up). */
export default async function ChatPage({ params }: PageProps<"/chats/[id]">) {
  const user = await requireUser();
  const { id } = await params;
  const [chat, s] = await Promise.all([
    db.chatSession.findUnique({
      where: { id },
      select: { id: true, requesterId: true, agentId: true, groupId: true, status: true, topic: true, requester: { select: { name: true, email: true } }, request: { select: { number: true } } },
    }),
    getSetting("chat"),
  ]);
  // The requester's own view is in the portal; here only representatives who may see the chat.
  if (!chat || chat.requesterId === user.id || !chatAccess(user, chat, s).read) notFound();
  const access = chatAccess(user, chat, s);
  const initial = await chatUpdate(user, id, 0);
  const mineActive = chat.status === "ACTIVE" && chat.agentId === user.id;
  const mine = chat.agentId === user.id;
  // Phase 347: canned replies, only for the representative writing in the chat.
  const replies = mineActive ? (await filledChatReplies(user, { requesterName: chat.requester.name, topic: chat.topic })).map((r) => ({ id: r.id, name: r.name, body: r.text })) : [];

  return (
    <div>
      <PageHeader
        back={{ href: "/chats", label: "Live chat" }}
        title={chat.topic}
        description={`${chat.requester.name} (${chat.requester.email})`}
        actions={
          <div className="flex flex-wrap gap-2">
            {access.accept ? <ConfirmButton action={acceptChatAction.bind(null, id)} label="Accept" variant="primary" /> : null}
            {mineActive || access.accept ? <ConfirmButton action={endChatAction.bind(null, id)} label="End chat" confirm="End this chat?" /> : null}
          </div>
        }
      />
      <div className="grid gap-5 lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
        <ChatPanel chatId={id} initial={initial} pollMs={CHAT_POLL_MS} maxLength={CHAT_MESSAGE_MAX} replies={replies} />
        {mine ? (
          <Card className="space-y-4 p-5">
            {chat.request ? (
              <p className="text-sm">
                This chat is on{" "}
                <Link href={`/requests/${chat.request.number}`} className="text-indigo-700 hover:underline">
                  request #{chat.request.number}
                </Link>
                .
              </p>
            ) : (
              <>
                <div>
                  <h2 className="text-[0.9375rem] font-bold text-sd-title">Raise a request</h2>
                  <p className="mt-1 text-xs text-sd-muted">An incident for {chat.requester.name}, with this chat as its description, assigned to you.</p>
                  <div className="mt-2">
                    <ConfirmButton action={chatToRequestAction.bind(null, id)} label="Raise a request from this chat" />
                  </div>
                </div>
                <div className="border-t border-sd-border pt-4">
                  <h2 className="text-[0.9375rem] font-bold text-sd-title">Add to a request</h2>
                  <p className="mt-1 text-xs text-sd-muted">One of {chat.requester.name}&apos;s requests; the chat goes on it as an internal note.</p>
                  <ActionForm action={chatToExistingAction.bind(null, id)} submitLabel="Add to request" className="mt-2 space-y-2">
                    <Field label="Request number" name="number">
                      <Input name="number" type="number" min={1} className="w-40" />
                      <FieldError name="number" />
                    </Field>
                  </ActionForm>
                </div>
              </>
            )}
          </Card>
        ) : null}
      </div>
    </div>
  );
}
