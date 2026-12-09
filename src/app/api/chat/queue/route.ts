import { getCurrentUser } from "@/lib/auth/session";
import { ChatError, chatQueue } from "@/lib/chat/service";

/**
 * Phase 345: the chat queue a representative's page polls (waiting chats they may take, their own
 * open ones). Polling it while switched to Online keeps them counted as available.
 */
export async function GET() {
  const user = await getCurrentUser();
  if (!user) return Response.json({ error: "Sign in." }, { status: 401 });
  try {
    return Response.json(await chatQueue(user), { headers: { "Cache-Control": "no-store" } });
  } catch (err) {
    if (err instanceof ChatError) return Response.json({ error: err.message }, { status: 403, headers: { "Cache-Control": "no-store" } });
    throw err;
  }
}
