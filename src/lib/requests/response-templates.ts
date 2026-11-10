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
