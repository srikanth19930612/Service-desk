// Phase 240: a request conversation's order, oldest first or newest first.
import { describe, expect, it } from "vitest";
import { CONVERSATION_ORDERS, conversationOrderOf, inConversationOrder, otherConversationOrder } from "./conversation-order";

const at = (m: number) => new Date(Date.UTC(2026, 10, 18, 10, m));
const items = [
  { id: "b", at: at(5) },
  { id: "a", at: at(1) },
  { id: "c1", at: at(9) },
  { id: "c2", at: at(9) },
];

describe("a request conversation's order", () => {
  it("is oldest first unless newest first is asked for", () => {
    expect(conversationOrderOf("newest")).toBe("newest");
    expect(conversationOrderOf("oldest")).toBe("oldest");
    expect(conversationOrderOf(null)).toBe("oldest");
    expect(conversationOrderOf("sideways")).toBe("oldest");
    expect(CONVERSATION_ORDERS).toEqual({ oldest: "Oldest first", newest: "Newest first" });
  });

  it("toggles between the two", () => {
    expect(otherConversationOrder("oldest")).toBe("newest");
    expect(otherConversationOrder("newest")).toBe("oldest");
  });

  it("lists messages by date either way, keeping messages of the same moment in their given order", () => {
    expect(inConversationOrder(items, "oldest").map((x) => x.id)).toEqual(["a", "b", "c1", "c2"]);
    expect(inConversationOrder(items, "newest").map((x) => x.id)).toEqual(["c1", "c2", "b", "a"]);
    // The input is left as it was.
    expect(items.map((x) => x.id)).toEqual(["b", "a", "c1", "c2"]);
  });
});
