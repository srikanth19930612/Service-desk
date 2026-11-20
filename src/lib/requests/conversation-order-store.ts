// Phase 240: each person's order for request conversations, kept on their user record.
import { db } from "@/lib/db";
import { conversationOrderOf, type ConversationOrder } from "./conversation-order";

/** This person's order (oldest first unless they chose newest). */
export async function conversationOrderFor(userId: string): Promise<ConversationOrder> {
  const user = await db.user.findUnique({ where: { id: userId }, select: { conversationOrder: true } });
  return conversationOrderOf(user?.conversationOrder);
}

/** Saves this person's order; oldest first is the start, kept as nothing. */
export async function saveConversationOrder(userId: string, order: ConversationOrder) {
  await db.user.update({ where: { id: userId }, data: { conversationOrder: order === "newest" ? "newest" : null } });
}
