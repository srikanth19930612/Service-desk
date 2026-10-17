import { getCurrentUser } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { oneRequestWhere } from "@/lib/requests/scope";
import { readStoredFile } from "@/lib/storage";

/** Serves an attachment after checking the user may see its request. Always a download. */
export async function GET(_: Request, ctx: RouteContext<"/attachments/[id]">) {
  const user = await getCurrentUser();
  if (!user) return new Response("Unauthorized", { status: 401 });
  const { id } = await ctx.params;
  const attachment = await db.attachment.findUnique({
    where: { id },
    include: { comment: { select: { requestId: true, kind: true, isPublic: true } } },
  });
  const requestId = attachment?.requestId ?? attachment?.comment?.requestId;
  if (!attachment || !requestId) return new Response("Not found", { status: 404 });

  const where = oneRequestWhere(user, "view", requestId);
  if (!where || !(await db.request.findFirst({ where, select: { id: true } }))) return new Response("Not found", { status: 404 });
  // Requesters never see files attached to internal notes.
  if (user.userType === "REQUESTER" && attachment.comment?.kind === "NOTE" && !attachment.comment.isPublic) {
    return new Response("Not found", { status: 404 });
  }

  let data: Buffer;
  try {
    data = await readStoredFile(attachment.storageKey);
  } catch {
    return new Response("File missing", { status: 410 });
  }
  const asciiName = attachment.fileName.replace(/[^\x20-\x7e]/g, "_").replace(/"/g, "");
  return new Response(new Uint8Array(data), {
    headers: {
      "Content-Type": "application/octet-stream",
      "Content-Disposition": `attachment; filename="${asciiName}"; filename*=UTF-8''${encodeURIComponent(attachment.fileName)}`,
      "Content-Length": String(data.length),
      "X-Content-Type-Options": "nosniff",
      "Cache-Control": "private, no-store",
    },
  });
}
