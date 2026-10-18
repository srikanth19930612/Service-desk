import { can, getCurrentUser } from "@/lib/auth/session";
import { getSetting } from "@/lib/settings";
import { searchSolutions, solutionRef } from "@/lib/solutions/service";

/** Up to five articles matching what the user is typing (requesters: published public only). */
export async function GET(request: Request) {
  const user = await getCurrentUser();
  if (!user) return Response.json([], { status: 401 });
  const q = (new URL(request.url).searchParams.get("q") ?? "").trim().slice(0, 200);
  if (q.length < 3) return Response.json([]);
  const technician = user.userType === "TECHNICIAN" && can(user, "solutions", "view");
  if (!technician && !(await getSetting("solutions")).portalSearch) return Response.json([]);
  const { hits } = await searchSolutions(technician ? { q, status: "APPROVED", limit: 5, viewer: { id: user.id, groupIds: user.groupIds, canApprove: can(user, "solutions", "approve") } } : { q, publicOnly: true, limit: 5 });
  return Response.json(
    hits.map((h) => ({ ref: solutionRef(h.number), number: h.number, title: h.title, snippet: h.snippet })),
    { headers: { "Cache-Control": "no-store" } },
  );
}
