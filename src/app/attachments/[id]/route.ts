import { can, getCurrentUser } from "@/lib/auth/session";
import { chatAccess } from "@/lib/chat/service";
import { db } from "@/lib/db";
import { getSetting } from "@/lib/settings";
import { portalVisibleWhere, requesterMaySeeSolution } from "@/lib/portal";
import { attachmentOwner, recordAttachmentAccess } from "@/lib/record-attachments";
import { sharedWith } from "@/lib/solutions/service";
import { oneRequestWhere } from "@/lib/requests/scope";
import { RCA_SLOT } from "@/lib/requests/rca";
import { readStoredFile } from "@/lib/storage";
import { sniffPicture } from "@/lib/rich-text/pictures";

/**
 * Serves an attachment after checking the user may see its record (request, solution, problem, change, release, project, milestone or project task).
 * A download, except (Phase 420) with ?inline=1 for a file whose own bytes say it is a PNG, JPEG, GIF or WebP picture:
 * that is how a picture pasted into a text shows in place. The access checks are the same either way.
 */
export async function GET(req: Request, ctx: RouteContext<"/attachments/[id]">) {
  const inline = new URL(req.url).searchParams.get("inline") === "1";
  const user = await getCurrentUser();
  if (!user) return new Response("Unauthorized", { status: 401 });
  const { id } = await ctx.params;
  const attachment = await db.attachment.findUnique({
    where: { id },
    include: {
      comment: { select: { requestId: true, kind: true, isPublic: true } },
      solution: { select: { status: true, isPublic: true, isDeleted: true, expiresAt: true, userGroupIds: true, sharedGroupIds: true, authorId: true } },
      chatMessage: { select: { session: { select: { id: true, requesterId: true, agentId: true, groupId: true, status: true } } } },
    },
  });
  if (!attachment) return new Response("Not found", { status: 404 });

  // Phase 347: a live chat file goes to whoever may read the chat (its requester, and the chat
  // representatives who may see it); a chat file that also names another owner is nobody's.
  if (attachment.chatMessage) {
    if (attachmentOwner({ ...attachment, chatMessageId: null }) !== null) return new Response("Not found", { status: 404 });
    if (!chatAccess(user, attachment.chatMessage.session, await getSetting("chat")).read) return new Response("Not found", { status: 404 });
    return download(attachment, inline);
  }

  // Phase 179: a problem, change, release or project file (Phase 181: milestone or project task
  // file) goes by that record's own access; a file with no owner, or with more than one, is
  // nobody's to download.
  const owner = attachmentOwner(attachment);
  if (owner === null) return new Response("Not found", { status: 404 });
  if (owner !== "other") {
    if (!(await recordAttachmentAccess(user, owner))) return new Response("Not found", { status: 404 });
  } else if (attachment.solution) {
    // Knowledge base files: technicians with solution access to whom the article is shared, as on the
    // article's page (SEC-23: an article shared with other groups only kept its files open to them);
    // others only what the portal's article page would show them (the knowledge base on, a published
    // public article, their user groups).
    const ok =
      user.userType === "TECHNICIAN"
        ? can(user, "solutions", "view") && sharedWith(attachment.solution, { id: user.id, groupIds: user.groupIds, canApprove: can(user, "solutions", "approve") })
        : await requesterMaySeeSolution(user.id, attachment.solution);
    if (!ok) return new Response("Not found", { status: 404 });
  } else {
    const requestId = attachment.requestId ?? attachment.comment?.requestId;
    if (!requestId) return new Response("Not found", { status: 404 });
    // Requesters get the same answer as the portal pages (own requests, plus their department's
    // when that is switched on); technicians go by their request permissions.
    const where = user.userType === "REQUESTER" ? { AND: [await portalVisibleWhere(user.id), { id: requestId }] } : oneRequestWhere(user, "view", requestId);
    if (!where || !(await db.request.findFirst({ where, select: { id: true } }))) return new Response("Not found", { status: 404 });
    // Phase 450: nor the RCA report, unless they are of the desk.
    if (user.userType === "REQUESTER" && attachment.slot === RCA_SLOT) return new Response("Not found", { status: 404 });
    // Requesters never see files attached to internal notes.
    if (user.userType === "REQUESTER" && attachment.comment?.kind === "NOTE" && !attachment.comment.isPublic) {
      return new Response("Not found", { status: 404 });
    }
  }

  return download(attachment, inline);
}

async function download(attachment: { storageKey: string; fileName: string }, inline = false) {
  let data: Buffer;
  try {
    data = await readStoredFile(attachment.storageKey);
  } catch {
    return new Response("File missing", { status: 410 });
  }
  const asciiName = attachment.fileName.replace(/[^\x20-\x7e]/g, "_").replace(/"/g, "");
  // Shown in place only as one of the four picture types, told by the bytes (never SVG or HTML),
  // and with nothing allowed to run or load from it.
  const picture = inline ? sniffPicture(data) : null;
  if (picture) {
    return new Response(new Uint8Array(data), {
      headers: {
        "Content-Type": picture,
        "Content-Disposition": `inline; filename="${asciiName}"`,
        "Content-Length": String(data.length),
        "X-Content-Type-Options": "nosniff",
        "Content-Security-Policy": "default-src 'none'; sandbox",
        "Cache-Control": "private, no-store",
      },
    });
  }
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
