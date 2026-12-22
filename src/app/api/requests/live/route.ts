import { getCurrentUser } from "@/lib/auth/session";
import { listMark, requestMark } from "@/lib/requests/live";

const NO_STORE = { "Cache-Control": "no-store" };

/**
 * Phase 402: the marks the request list (no `request`) and an open request (`?request=<id>`) poll
 * to tell whether what they show has changed. Only for what the person may see.
 */
export async function GET(req: Request) {
  const user = await getCurrentUser();
  if (!user) return Response.json({ error: "Sign in." }, { status: 401, headers: NO_STORE });
  const id = new URL(req.url).searchParams.get("request");
  if (id) {
    const mark = await requestMark(user, id);
    return mark === null ? Response.json({ error: "Not found." }, { status: 404, headers: NO_STORE }) : Response.json({ mark }, { headers: NO_STORE });
  }
  return Response.json({ mark: await listMark(user) }, { headers: NO_STORE });
}
