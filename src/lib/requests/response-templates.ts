// Reply and resolution templates: canned text a technician drops into a reply or a resolution.
// Templates are filled on the server with the same placeholders as notification emails.
import type { ResponseKind } from "@/generated/prisma/client";
import type { CurrentUser } from "@/lib/auth/user-context";
import { db } from "@/lib/db";
import { getSetting } from "@/lib/settings";
import { NOTIFY_INCLUDE, placeholderValues } from "./notify";
import { renderTemplate } from "./notification-events";

export const RESPONSE_PLACEHOLDERS = [
  "request.ref",
  "request.subject",
  "request.status",
  "request.priority",
  "request.dueBy",
  "request.portalLink",
  "request.resolution",
  "requester.name",
  "technician.name",
  "group.name",
  "me.name",
] as const;

/** Phase 347: what a live chat reply may fill in (a chat has no request to fill from). */
export const CHAT_PLACEHOLDERS = ["requester.name", "chat.topic", "me.name"] as const;

/** What each kind of template is used for, as Setup lists it. */
export const RESPONSE_KIND_LABEL: Record<ResponseKind, string> = { REPLY: "Replies", RESOLUTION: "Resolutions", CHAT: "Live chat" };

/** Templates the user may use: those open to everyone plus those shared with one of their groups. */
export function visibleTemplatesWhere(user: Pick<CurrentUser, "groupIds">, kind: ResponseKind) {
  return { isActive: true, kind, OR: [{ groupIds: { isEmpty: true } }, { groupIds: { hasSome: user.groupIds } }] };
}

export type FilledTemplate = { id: string; name: string; text: string };

/** Loads the templates the user may use and fills them in for one request. */
export async function filledTemplates(requestId: string, kind: ResponseKind, user: Pick<CurrentUser, "groupIds" | "name">): Promise<FilledTemplate[]> {
  const [templates, request, prefixes] = await Promise.all([
    db.responseTemplate.findMany({ where: visibleTemplatesWhere(user, kind), orderBy: [{ sortOrder: "asc" }, { name: "asc" }] }),
    db.request.findUnique({ where: { id: requestId }, include: NOTIFY_INCLUDE }),
    getSetting("requests"),
  ]);
  if (!request || templates.length === 0) return [];
  const values = placeholderValues(request, prefixes, { "me.name": user.name });
  return templates.map((t) => ({ id: t.id, name: t.name, text: renderTemplate(t.body, values) }));
}

/** Phase 347: the live chat replies the user may use, filled in for one chat. */
export async function filledChatReplies(user: Pick<CurrentUser, "groupIds" | "name">, chat: { requesterName: string; topic: string }): Promise<FilledTemplate[]> {
  const templates = await db.responseTemplate.findMany({ where: visibleTemplatesWhere(user, "CHAT"), orderBy: [{ sortOrder: "asc" }, { name: "asc" }] });
  const values = { "requester.name": chat.requesterName, "chat.topic": chat.topic, "me.name": user.name };
  return templates.map((t) => ({ id: t.id, name: t.name, text: renderTemplate(t.body, values) }));
}
