import { instanceSettings } from "@/lib/instance";
import { readStoredFile } from "@/lib/storage";

/**
 * The instance's logo, for the top bar and the sign-in page (public: it is shown before
 * sign-in). Only checked image types were stored; served with that type and never sniffed.
 */
export async function GET() {
  const { logo } = await instanceSettings();
  if (!logo) return new Response("Not found", { status: 404 });
  let data: Buffer;
  try {
    data = await readStoredFile(logo.storageKey);
  } catch {
    return new Response("Not found", { status: 404 });
  }
  return new Response(new Uint8Array(data), {
    headers: {
      "Content-Type": logo.mimeType,
      "Content-Length": String(data.length),
      "X-Content-Type-Options": "nosniff",
      "Cache-Control": "public, max-age=86400",
      "Content-Security-Policy": "default-src 'none'",
    },
  });
}
