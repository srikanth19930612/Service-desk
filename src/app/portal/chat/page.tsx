import Link from "next/link";
import { ActionForm, ConfirmButton, FieldError } from "@/components/action-form";
import { ChatPanel } from "@/components/chat-panel";
import { Field, Input, Select } from "@/components/ui";
import { requireUser } from "@/lib/auth/session";
import { endChatAction, startChatAction } from "@/lib/chat/actions";
import { CHAT_MESSAGE_MAX, CHAT_POLL_MS, CHAT_TOPIC_MAX, chatGroups, chatUpdate, onlineRepresentatives, openChatOf, recentChatOf } from "@/lib/chat/service";
import { db } from "@/lib/db";
import { requestRefs } from "@/lib/requests/refs";
import { getSetting } from "@/lib/settings";

/** Phase 345: the requester's live chat: start one, or carry on with the one going. */
export default async function PortalChat() {
  const user = await requireUser();
  const s = await getSetting("chat");
  if (!s.enabled) {
    return (
      <div className="mx-auto max-w-2xl">
        <h1 className="text-[1.5rem] font-extrabold text-sd-title">Chat with us</h1>
        <p className="mt-3 text-sd-muted">
          Live chat is not available.{" "}
          <Link href="/portal/catalog" className="text-indigo-700 hover:underline">
            Raise a request
          </Link>{" "}
          instead.
        </p>
      </div>
    );
  }
  const open = await openChatOf(user.id);
  if (open) {
    const initial = await chatUpdate(user, open.id, 0);
    return (
      <div className="mx-auto max-w-2xl">
        <div className="mb-3 flex items-center justify-between gap-3">
          <h1 className="text-[1.5rem] font-extrabold text-sd-title">Chat with us</h1>
          <ConfirmButton action={endChatAction.bind(null, open.id)} label="End chat" variant="secondary" confirm="End this chat?" />
        </div>
        <ChatPanel chatId={open.id} initial={initial} pollMs={CHAT_POLL_MS} maxLength={CHAT_MESSAGE_MAX} />
      </div>
    );
  }
  const [groups, own, last] = await Promise.all([
    chatGroups(s),
    db.request.findMany({
      where: { requesterId: user.id, isDeleted: false, status: { statusType: "IN_PROGRESS" } },
      orderBy: { createdAt: "desc" },
      take: 30,
      select: { number: true, subject: true },
    }),
    db.chatSession.findFirst({ where: { requesterId: user.id, status: "ENDED" }, orderBy: { endedAt: "desc" }, select: { request: { select: { number: true } } } }),
  ]);
  const refOf = await requestRefs([...own.map((r) => r.number), ...(last?.request ? [last.request.number] : [])]);
  const available = (await onlineRepresentatives(s, null)) > 0;
  // A chat that just ended (the representative may have closed it) stays readable for a while.
  const recentId = (await recentChatOf(user.id))?.id;
  const recent = recentId ? await chatUpdate(user, recentId, 0) : null;
  return (
    <div className="mx-auto max-w-2xl">
      <h1 className="text-[1.5rem] font-extrabold text-sd-title">Chat with us</h1>
      {recent && recentId ? (
        <div className="mt-3">
          <ChatPanel key={recentId} chatId={recentId} initial={recent} pollMs={CHAT_POLL_MS} maxLength={CHAT_MESSAGE_MAX} />
        </div>
      ) : null}
      {last?.request ? (
        <p className="mt-2 text-[0.875rem] text-sd-muted">
          Your last chat is on{" "}
          <Link href={`/portal/requests/${last.request.number}`} className="text-indigo-700 hover:underline">
            request {refOf(last.request.number)}
          </Link>
          .
        </p>
      ) : null}
      {available ? (
        <ActionForm action={startChatAction} submitLabel="Start chat" className="mt-4 grid gap-4 rounded-xl bg-white p-5 shadow-card">
          <Field label="What do you need?" name="topic">
            <Input name="topic" maxLength={CHAT_TOPIC_MAX} required />
            <FieldError name="topic" />
          </Field>
          {groups.length ? (
            <Field label="Team" name="groupId">
              <Select name="groupId" options={groups.map((g) => ({ value: g.id, label: g.name }))} placeholder="— choose a team —" />
              <FieldError name="groupId" />
            </Field>
          ) : null}
          {own.length ? (
            <Field label="About one of your requests (optional)" name="requestNumber">
              <Select name="requestNumber" options={own.map((r) => ({ value: String(r.number), label: `${refOf(r.number)} ${r.subject}` }))} placeholder="— a new question —" />
              <FieldError name="requestNumber" />
            </Field>
          ) : null}
        </ActionForm>
      ) : (
        <p className="mt-4 rounded-xl bg-white p-5 text-sd-muted shadow-card">
          Nobody is available to chat right now.{" "}
          <Link href="/portal/catalog" className="text-indigo-700 hover:underline">
            Raise a request
          </Link>{" "}
          and we will get back to you.
        </p>
      )}
    </div>
  );
}
