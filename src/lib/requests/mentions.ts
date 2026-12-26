// @mentions in request notes. The note box inserts @[Name] and sends the person's id; a
// mention counts only for an active technician who may see the request and whose @[Name]
// is still in the text. Names typed by hand never mention anyone.
import { loadUserContext } from "@/lib/auth/user-context";
import type { Prisma } from "@/generated/prisma/client";
import { db } from "@/lib/db";
import { oneRequestWhere } from "./scope";
import { escapeHtml } from "@/lib/rich-text/text";

type Tx = Prisma.TransactionClient | typeof db;

/** @[Name] as the note box writes it. */
export const MENTION = /@\[([^\]\n]{1,120})\]/g;

/** The text as it reads in a mail: @[Name] becomes @Name. */
export const plainMentions = (text: string) => text.replace(MENTION, "@$1");

/** @[Name] inside sanitized HTML: never across a tag (no < or > inside the brackets). */
const MENTION_IN_HTML = /@\[([^\]\n<>]{1,120})\]/g;
const unescapeHtml = (s: string) => s.replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, "&");

/**
 * A formatted note (Phase 169) as shown: its real mentions marked, any other @[Name] read as
 * plain @Name. Works on cleaned HTML and escapes every name it writes back.
 */
export function markMentionsHtml(html: string, names: Set<string>) {
  return html.replace(MENTION_IN_HTML, (_, raw: string) => {
    const name = unescapeHtml(raw).trim();
    const shown = escapeHtml(name);
    return names.has(name) ? `<span data-mention class="rounded bg-indigo-50 px-0.5 font-medium text-indigo-700">@${shown}</span>` : `@${shown}`;
  });
}

/** Whether this person may open the request, by their roles now. */
export async function mayView(tx: Tx, userId: string, requestId: string) {
  const ctx = await loadUserContext(userId);
  const where = ctx ? oneRequestWhere(ctx, "view", requestId) : null;
  return where ? (await tx.request.count({ where })) > 0 : false;
}

/** The people a note really mentions, from the ids the note box sent. */
export async function resolveMentions(tx: Tx, requestId: string, body: string, ids: string[], authorId: string | null) {
  const wanted = [...new Set(ids)].filter((id) => id && id !== authorId).slice(0, 20);
  if (!wanted.length) return [];
  const named = new Set([...body.matchAll(MENTION)].map((m) => m[1].trim()));
  const users = await tx.user.findMany({ where: { id: { in: wanted }, isActive: true, userType: "TECHNICIAN" }, select: { id: true, name: true, email: true } });
  const kept = [];
  for (const u of users) if (named.has(u.name) && (await mayView(tx, u.id, requestId))) kept.push(u);
  return kept;
}

/** Technicians the note box suggests: active ones who may see the request. */
export async function mentionCandidates(requestId: string, exceptId: string) {
  const techs = await db.user.findMany({ where: { isActive: true, userType: "TECHNICIAN", id: { not: exceptId } }, orderBy: { name: "asc" }, select: { id: true, name: true }, take: 300 });
  const out: { id: string; name: string }[] = [];
  for (const t of techs) if (await mayView(db, t.id, requestId)) out.push(t);
  return out;
}
