// Phase 240: each person's order for request conversations, kept on their user record: oldest first
// until they choose, newest first once chosen, and oldest first again stored as nothing.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { db } from "@/lib/db";
import { conversationOrderFor, saveConversationOrder } from "@/lib/requests/conversation-order-store";

const MARK = "@p240.int.test";
let techId = "";
let otherId = "";

async function cleanup() {
  await db.user.deleteMany({ where: { email: { endsWith: MARK } } });
}

beforeAll(async () => {
  await cleanup();
  techId = (await db.user.create({ data: { email: `tech${MARK}`, name: "P240 Tech", userType: "TECHNICIAN" } })).id;
  otherId = (await db.user.create({ data: { email: `other${MARK}`, name: "P240 Other", userType: "TECHNICIAN" } })).id;
});

afterAll(async () => {
  await cleanup();
  await db.$disconnect();
});

const stored = async (id: string) => (await db.user.findUniqueOrThrow({ where: { id }, select: { conversationOrder: true } })).conversationOrder;

describe("a person's conversation order", () => {
  it("is oldest first until they choose", async () => {
    expect(await conversationOrderFor(techId)).toBe("oldest");
    expect(await stored(techId)).toBeNull();
  });

  it("keeps newest first once chosen, for that person only", async () => {
    await saveConversationOrder(techId, "newest");
    expect(await conversationOrderFor(techId)).toBe("newest");
    expect(await stored(techId)).toBe("newest");
    expect(await conversationOrderFor(otherId)).toBe("oldest");
  });

  it("stores oldest first as nothing", async () => {
    await saveConversationOrder(techId, "oldest");
    expect(await conversationOrderFor(techId)).toBe("oldest");
    expect(await stored(techId)).toBeNull();
  });

  it("reads anything unknown as oldest first", async () => {
    await db.user.update({ where: { id: techId }, data: { conversationOrder: "sideways" } });
    expect(await conversationOrderFor(techId)).toBe("oldest");
  });
});
