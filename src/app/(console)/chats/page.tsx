import { redirect } from "next/navigation";
import { ConfirmButton } from "@/components/action-form";
import { ChatQueueList } from "@/components/chat-queue";
import { Badge, PageHeader } from "@/components/ui";
import { requireUser } from "@/lib/auth/session";
import { setOnlineAction } from "@/lib/chat/actions";
import { chatQueue, isRepresentative } from "@/lib/chat/service";
import { getSetting } from "@/lib/settings";

const QUEUE_POLL_MS = 5_000;

/** Phase 345: the chat queue of a chat representative (Setup › Live chat names them). */
export default async function ChatsPage() {
  const user = await requireUser();
  const s = await getSetting("chat");
  if (!s.enabled || !isRepresentative(user, s)) redirect("/forbidden");
  const queue = await chatQueue(user);
  return (
    <div>
      <PageHeader
        title="Live chat"
        description="Chats requesters start from the portal. Requesters can start one only while a representative is online with this page open."
        actions={
          <div className="flex items-center gap-2">
            {queue.online ? <Badge color="#16a34a">Online</Badge> : <Badge color="#94a3b8">Offline</Badge>}
            <ConfirmButton action={setOnlineAction.bind(null, !queue.online)} label={queue.online ? "Go offline" : "Go online"} />
          </div>
        }
      />
      {/* Keyed on the switch so Go online/offline shows at once, not at the next poll. */}
      <ChatQueueList key={String(queue.online)} initial={queue} pollMs={QUEUE_POLL_MS} />
    </div>
  );
}
