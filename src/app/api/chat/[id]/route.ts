import { getCurrentUser } from "@/lib/auth/session";
import { ChatError, chatUpdate } from "@/lib/chat/service";

/**
 * Phase 345: a chat's messages after ?after=<seq>, and its state. Read only (sending is a server
 * action). Only the chat's requester and the representatives who may see it get an answer.
 */
export async function GET(request: Request, ctx: RouteContext<"/api/chat/[id]">) {
  const user = await getCurrentUser();
  if (!user) return Response.json({ error: "Sign in." }, { status: 401 });
  const { id } = await ctx.params;
  const after = Number(new URL(request.url).searchParams.get("after") ?? 0);
  try {
    const update = await chatUpdate(user, id, Number.isSafeInteger(after) && after > 0 ? after : 0);
    return Response.json(update, { headers: { "Cache-Control": "no-store" } });
  } catch (err) {
    if (err instanceof ChatError) return Response.json({ error: err.message }, { status: 404, headers: { "Cache-Control": "no-store" } });
    throw err;
  }
}
