import { apiCaller } from "@/lib/api/caller";
import { apiJson } from "@/lib/api/respond";

/** Phase 426: what the key is and may do. For checking that a key works. */
export async function GET(request: Request) {
  const caller = await apiCaller(request, null);
  if (caller instanceof Response) return caller;
  return apiJson({ data: { key: caller.keyName, starts_with: caller.prefix, scopes: caller.scopes, acts_as: caller.user.name } });
}