import { AVATAR_TYPES } from "@/lib/avatar";
import { readAvatar } from "@/lib/avatar-store";
import { getCurrentUser } from "@/lib/auth/session";

/**
 * Phase 360: a person's profile picture. Any signed-in person may see anyone's (it shows beside
 * their name); nobody signed out may. Only checked PNG, JPEG and WebP files were stored: the file
 * is sent with the stored type, never sniffed, shown in place and given a fixed name, and the
 * response may load nothing and run nothing (every answer of this route says so; the proxy leaves
 * this path's policy to the route). An unknown person, or one without a picture, answers 404.
 *
 * The address carries the picture's token (`?v=`). With the current token the browser may keep its
 * own copy for a day, since a new picture gets a new address; any other address is checked
 * again each time. Never a shared cache: the picture is for signed-in people only.
 */
const LOCKED = { "X-Content-Type-Options": "nosniff", "Content-Security-Policy": "default-src 'none'; sandbox" };
const refusal = (status: number, text: string) => new Response(text, { status, headers: { ...LOCKED, "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "private, no-store" } });

export async function GET(request: Request, ctx: RouteContext<"/avatars/[id]">) {
  const user = await getCurrentUser();
  if (!user) return refusal(401, "Unauthorized");
  const { id } = await ctx.params;
  const picture = await readAvatar(id);
  if (!picture) return refusal(404, "Not found");
  const current = new URL(request.url).searchParams.get("v") === picture.version;
  return new Response(new Uint8Array(picture.data), {
    headers: {
      "Content-Type": picture.type,
      "Content-Length": String(picture.data.length),
      "Content-Disposition": `inline; filename="profile-picture.${AVATAR_TYPES[picture.type]}"`,
      ...LOCKED,
      "Cache-Control": current ? "private, max-age=86400, immutable" : "private, no-cache",
    },
  });
}
