import { answer } from "@/lib/api/answer";
import { apiCaller } from "@/lib/api/caller";
import { oneRequest } from "@/lib/api/requests";

/** Phase 426: one request by its number. */
export async function GET(request: Request, ctx: RouteContext<"/api/v1/requests/[number]">) {
  const caller = await apiCaller(request, "requests.read");
  if (caller instanceof Response) return caller;
  return answer(await oneRequest(caller, (await ctx.params).number));
}