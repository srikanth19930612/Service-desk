import { answer } from "@/lib/api/answer";
import { apiCaller } from "@/lib/api/caller";
import { createFromApi, listRequests } from "@/lib/api/requests";
import { readJsonBody } from "@/lib/api/respond";

/** Phase 426: the requests the key's person may see (?status, ?updated_since, ?after, ?limit). */
export async function GET(request: Request) {
  const caller = await apiCaller(request, "requests.read");
  if (caller instanceof Response) return caller;
  return answer(await listRequests(caller, new URL(request.url).searchParams));
}

/** Phase 426: raises a request. */
export async function POST(request: Request) {
  const caller = await apiCaller(request, "requests.write");
  if (caller instanceof Response) return caller;
  const body = await readJsonBody(request);
  if (body instanceof Response) return body;
  return answer(await createFromApi(caller, body), 201);
}