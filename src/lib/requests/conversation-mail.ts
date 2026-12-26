// Phase 447: a request's whole conversation, first message to last, for the mail that hands it to a
// manager: the description, the replies, the requester's messages and the notes the requester may read.
// Private notes stay on the request page: a manager who answers the mail quotes it, and that answer
// can reach the requester. Pictures and files go with the mail while they fit its limit.
import type { Prisma } from "@/generated/prisma/client";
import { db } from "@/lib/db";
import { pictureCid } from "@/lib/rich-text/mail-html";
import { pictureIds } from "@/lib/rich-text/pictures";
import type { MailFile } from "@/lib/storage";
import { appTimeZone, formatDateTimeFor } from "@/lib/time";
import { plainMentions } from "./mentions";

type Tx = Prisma.TransactionClient | typeof db;

/** Characters of text one mail carries. Longer conversations keep the first message and the newest. */
export const CONVERSATION_MAX = 300_000;

export type ConversationMessage = { who: string; what: string; at: string; body: string; bodyHtml: string | null; files: string[] };

const escapeHtml = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const asHtml = (text: string) =>
  text
    .trim()
    .split(/\n{2,}/)
    .map((p) => `<p>${escapeHtml(p).replace(/\n/g, "<br>")}</p>`)
    .join("");

/** The messages as one text and one piece of HTML (only tags the cleaner keeps). */
export function renderConversation(messages: ConversationMessage[], privateNotes: number, max = CONVERSATION_MAX): { text: string; html: string } {
  // The first message always goes, then the newest ones back to where the room ends.
  const sizeOf = (m: ConversationMessage) => m.body.length + (m.bodyHtml?.length ?? 0);
  let room = max - (messages[0] ? sizeOf(messages[0]) : 0);
  let from = messages.length;
  while (from > 1 && sizeOf(messages[from - 1]) <= room) room -= sizeOf(messages[--from]);
  const left = Math.max(0, from - 1);

  const text: string[] = [];
  const html: string[] = [];
  const add = (m: ConversationMessage) => {
    const files = m.files.length ? `Files: ${m.files.join(", ")}` : "";
    text.push([`${m.who} (${m.what}), ${m.at}`, m.body.trim() || "(no text)", files].filter(Boolean).join("\n"));
    html.push(`<p><strong>${escapeHtml(m.who)}</strong> (${escapeHtml(m.what)}), ${escapeHtml(m.at)}</p>${m.bodyHtml || asHtml(m.body || "(no text)")}${files ? `<p>${escapeHtml(files)}</p>` : ""}`);
  };
  const say = (line: string) => {
    text.push(line);
    html.push(`<p><em>${escapeHtml(line)}</em></p>`);
  };
  if (messages[0]) add(messages[0]);
  if (left) say(`${left} ${left === 1 ? "message is" : "messages are"} left out here: the conversation is too long for one email. Read all of it on the request page.`);
  for (const m of messages.slice(from)) add(m);
  if (privateNotes) say(`${privateNotes} private ${privateNotes === 1 ? "note is" : "notes are"} on the request page only.`);
  return { text: text.join("\n\n----------\n\n"), html: html.join("<hr>") };
}

/** The conversation of one request, with the files its mail carries (pictures in place first). */
export async function conversationForMail(tx: Tx, requestId: string): Promise<{ text: string; html: string; files: MailFile[] }> {
  const file = { select: { id: true, fileName: true, mimeType: true, size: true, storageKey: true } } as const;
  const r = await tx.request.findUniqueOrThrow({
    where: { id: requestId },
    select: {
      description: true,
      descriptionHtml: true,
      createdAt: true,
      requester: { select: { name: true } },
      site: { select: { timeZone: true } },
      attachments: { where: { commentId: null }, orderBy: { createdAt: "asc" }, ...file },
      comments: { orderBy: [{ createdAt: "asc" }, { id: "asc" }], select: { kind: true, isPublic: true, body: true, bodyHtml: true, authorEmail: true, createdAt: true, author: { select: { name: true } }, attachments: { orderBy: { createdAt: "asc" }, ...file } } },
    },
  });
  const zone = r.site?.timeZone ?? appTimeZone();
  const shown = r.comments.filter((c) => c.kind !== "NOTE" || c.isPublic);

  const pictures: MailFile[] = [];
  const files: MailFile[] = [];
  /** The names of a message's own files; its pictures show in the text and are not named again. */
  const take = (html: string | null, rows: (typeof r)["attachments"]) => {
    const inText = new Set(html ? pictureIds(html) : []);
    const names: string[] = [];
    for (const { id, ...f } of rows) {
      if (inText.has(id)) pictures.push({ ...f, cid: pictureCid(id) });
      else {
        files.push(f);
        names.push(f.fileName);
      }
    }
    return names;
  };

  const messages: ConversationMessage[] = [
    { who: r.requester.name, what: "request", at: formatDateTimeFor(null, r.createdAt, zone), body: r.description ?? "", bodyHtml: r.descriptionHtml, files: take(r.descriptionHtml, r.attachments) },
    ...shown.map((c) => ({
      who: c.author?.name ?? c.authorEmail ?? "Someone no longer listed",
      what: c.kind === "REPLY" ? "reply" : c.kind === "NOTE" ? "note" : "message",
      at: formatDateTimeFor(null, c.createdAt, zone),
      body: c.kind === "NOTE" ? plainMentions(c.body) : c.body,
      bodyHtml: c.bodyHtml && c.kind === "NOTE" ? plainMentions(c.bodyHtml) : c.bodyHtml,
      files: take(c.bodyHtml, c.attachments),
    })),
  ];
  return { ...renderConversation(messages, r.comments.length - shown.length), files: [...pictures, ...files] };
}
