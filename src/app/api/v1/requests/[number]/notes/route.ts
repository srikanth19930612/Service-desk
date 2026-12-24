import { answer } from "@/lib/api/answer";
import { apiCaller } from "@/lib/api/caller";
import { noteFromApi } from "@/lib/api/requests";
import { readJsonBody } from "@/lib/api/respond";

/** Phase 426: adds a note to a request. */
export async function POST(request: Request, ctx: RouteContext<"/api/v1/requests/[number]/notes">) {
  const caller = await apiCaller(request, "requests.write");
  if (caller instanceof Response) return caller;
  const body = await readJsonBody(request);
  if (body instanceof Response) return body;
  return answer(await noteFromApi(caller, (await ctx.params).number, body), 201);
}