// Phase 426: the API's answers. Always JSON, never stored by anything on the way, and an error
// always has the same shape: { error: { code, message, fields? } }.
const HEADERS = { "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" };

export function apiJson(body: unknown, status = 200, headers: Record<string, string> = {}) {
  return Response.json(body, { status, headers: { ...HEADERS, ...headers } });
}

export function apiError(status: number, code: string, message: string, extra: { headers?: Record<string, string>; fields?: Record<string, string[]> } = {}) {
  return apiJson({ error: { code, message, ...(extra.fields ? { fields: extra.fields } : {}) } }, status, extra.headers);
}

export const MAX_BODY_BYTES = 100_000;

/** The JSON object a call sent, or the answer that says what is wrong with it. */
export async function readJsonBody(request: Request): Promise<Record<string, unknown> | Response> {
  if (!(request.headers.get("content-type") ?? "").toLowerCase().includes("application/json")) {
    return apiError(415, "unsupported_media_type", 'Send JSON, with the header "Content-Type: application/json".');
  }
  const declared = Number(request.headers.get("content-length") ?? 0);
  if (declared > MAX_BODY_BYTES) return apiError(413, "too_large", `Send at most ${MAX_BODY_BYTES} bytes.`);
  const text = await request.text();
  if (Buffer.byteLength(text) > MAX_BODY_BYTES) return apiError(413, "too_large", `Send at most ${MAX_BODY_BYTES} bytes.`);
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    return apiError(400, "bad_json", "The body is not valid JSON.");
  }
  if (typeof value !== "object" || value === null || Array.isArray(value)) return apiError(400, "bad_json", "Send one JSON object.");
  return value as Record<string, unknown>;
}
