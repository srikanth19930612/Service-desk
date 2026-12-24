import { reportAlarm } from "@/lib/api/alarms";
import { apiCaller } from "@/lib/api/caller";
import { isFailure } from "@/lib/api/requests";
import { apiError, apiJson, readJsonBody } from "@/lib/api/respond";

/** Phase 427: a monitoring system reports an alarm ("problem" or "resolved"). */
export async function POST(request: Request) {
  const caller = await apiCaller(request, "alarms");
  if (caller instanceof Response) return caller;
  const body = await readJsonBody(request);
  if (body instanceof Response) return body;
  const result = await reportAlarm(caller, body);
  return isFailure(result) ? apiError(result.status, result.code, result.message, { fields: result.fields }) : apiJson({ data: result.data }, result.status);
}