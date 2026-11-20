// Phase 236: a page of the request's requester's requests, for the side panel's "View Requests by"
// dialog. Technicians who may see the request only; the rows stay within what they may see.
import { getCurrentUser } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { requesterViewOf } from "@/lib/requests/requester-requests";
import { requesterRequests } from "@/lib/requests/requester-requests-data";
import { requestWhereFor } from "@/lib/requests/scope";

export async function GET(request: Request, ctx: RouteContext<"/requests/[number]/requester-requests">) {
  const user = await getCurrentUser();
  if (!user) return new Response("Unauthorized", { status: 401 });
  if (user.userType !== "TECHNICIAN") return new Response("Forbidden", { status: 403 });
  const { number: raw } = await ctx.params;
  const number = /^\d{1,9}$/.test(raw) ? Number(raw) : NaN;
  const scope = requestWhereFor(user, "view");
  if (!scope || !Number.isFinite(number)) return new Response("Not found", { status: 404 });
  const found = await db.request.findFirst({ where: { AND: [scope, { number }] }, select: { requesterId: true } });
  if (!found) return new Response("Not found", { status: 404 });
  const sp = new URL(request.url).searchParams;
  const result = await requesterRequests(user, found.requesterId, requesterViewOf(sp.get("view")), sp.get("page"));
  if (!result) return new Response("Forbidden", { status: 403 });
  return Response.json(result, { headers: { "Cache-Control": "no-store" } });
}
