// Phase 240: the reference's sort toggle on a request's conversation: oldest first or newest first,
// each person's choice kept for every request until they change it. Oldest first stays the start
// (as the conversation has always read here), so nobody's conversations change until they choose. Pure.

export const CONVERSATION_ORDERS = { oldest: "Oldest first", newest: "Newest first" } as const;
export type ConversationOrder = keyof typeof CONVERSATION_ORDERS;

/** A stored or asked order: newest first only when it says so. */
export const conversationOrderOf = (v: unknown): ConversationOrder => (v === "newest" ? "newest" : "oldest");

/** The order the toggle switches to. */
export const otherConversationOrder = (o: ConversationOrder): ConversationOrder => (o === "newest" ? "oldest" : "newest");

/** The messages by date in the order chosen; messages at the same moment keep their given order. */
export function inConversationOrder<T extends { at: Date }>(items: readonly T[], order: ConversationOrder): T[] {
  const indexed = items.map((item, i) => ({ item, i }));
  const sign = order === "newest" ? -1 : 1;
  indexed.sort((a, b) => sign * (a.item.at.getTime() - b.item.at.getTime()) || a.i - b.i);
  return indexed.map((x) => x.item);
}
