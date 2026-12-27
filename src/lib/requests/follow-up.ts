// Phase 439: what happens to a requester's reply, by email or on the portal alike. Which request it
// belongs to is settled first (a merged request goes on in the one it was merged into, and a closed
// one that already has a follow-up goes on in that), then ./reopen says what the reply does there.
// A reply that comes after the reopen window raises a new request that names the closed one, carries
// the reply and its files, and leaves the old one closed. Server only.
import * as z from "zod";
import { activeSettable } from "@/lib/automation/active-values";
import { db } from "@/lib/db";
import { withPictures, type PostedPicture } from "@/lib/rich-text/picture-files";
import { htmlFor } from "@/lib/rich-text/sanitize";
import { getSetting } from "@/lib/settings";
import type { RefusedFile } from "@/lib/mail/refused-files";
import { removeFiles, type StoredFile } from "@/lib/storage";
import { formatRef } from "./ref";
import { replyOutcome, type ReplyOutcome } from "./reopen";
import { addComment, createRequest, FollowUpExistsError, RequestError, SYSTEM_ACTOR, type Actor } from "./service";

const TARGET = { status: true, requester: { select: { id: true, email: true, isActive: true } } } as const;

const loadTarget = (id: string) => db.request.findUnique({ where: { id }, include: TARGET });
type Target = NonNullable<Awaited<ReturnType<typeof loadTarget>>>;

/** The most steps followed from one request to the next: far more than any real chain, and an end to a loop. */
const MAX_STEPS = 50;

/** Whether someone already is part of a request's conversation: its requester, or someone kept informed. */
const takesPart = (r: Pick<Target, "requester" | "emailsToNotify" | "emailTo" | "emailCc">, email: string) =>
  [r.requester.email, ...r.emailsToNotify, ...r.emailTo, ...r.emailCc].some((e) => e.toLowerCase() === email.toLowerCase());

/**
 * The request a reply to `id` belongs to now. `mergedInto` is set when that request was merged into
 * one the writer has no part in (another person's): the reply must not be shown to that person, so
 * the caller keeps it on the writer's own request and only tells the technicians of the other.
 */
export async function replyTarget(id: string, writerEmail: string): Promise<{ target: Target; mergedInto: Target | null } | null> {
  let current = await loadTarget(id);
  if (!current) return null;
  const seen = new Set([current.id]);
  for (let step = 0; step < MAX_STEPS; step++) {
    // An open request takes its own replies, whatever was raised from it before.
    if (current.status.statusType !== "COMPLETED") break;
    const next: { id: string } | null = await db.request.findFirst({ where: { followUpOfId: current.id, isDeleted: false }, orderBy: { number: "desc" }, select: { id: true } });
    if (next && !seen.has(next.id)) {
      seen.add(next.id);
      current = (await loadTarget(next.id)) ?? current;
      continue;
    }
    if (!current.mergedIntoId || seen.has(current.mergedIntoId)) break;
    const into: Target | null = await loadTarget(current.mergedIntoId);
    if (!into || into.isDeleted) break;
    if (!takesPart(into, writerEmail)) return { target: current, mergedInto: into };
    seen.add(into.id);
    current = into;
  }
  return { target: current, mergedInto: null };
}

export type Reply = {
  /** The request the reply was written to (the email's thread, or the portal page). */
  requestId: string;
  actor: Actor;
  /** The writer's address (they may have no account). */
  email: string;
  body: string;
  bodyHtml?: string | null;
  files: StoredFile[];
  pictures?: PostedPicture[];
  channel: "email" | "portal";
  /** When the reply arrived: a mail read late still counts from when it came. */
  at?: Date;
  /** Email: a program's answer (see programAnswer): kept as a message, never reopens or raises a request. */
  messageOnly?: boolean;
  /** Email: whether this mail may raise a request (the setting and the mail filter). */
  mayCreate?: () => Promise<boolean>;
  emailMessageId?: string;
  emailTo?: string[];
  emailCc?: string[];
  /** Email: the other people on the mail, kept informed of a new request. */
  copyTo?: string[];
  /** Phase 504: email: files that were not kept, told in the new request's first mail. */
  refusedFiles?: RefusedFile[];
};

/** Where the reply went: on a request as a message, on it while reopening it, or to a new request. */
export type ReplyResult = { requestId: string; number: number; did: "ADDED" | "REOPENED" | "CREATED" };

/** Takes a requester's reply wherever it belongs. The caller has checked that they may write to `requestId`. */
export async function takeReply(reply: Reply): Promise<ReplyResult> {
  const found = await replyTarget(reply.requestId, reply.email);
  if (!found) throw new RequestError("Request not found.");
  const { target, mergedInto } = found;
  const settings = await getSetting("requests");
  if (mergedInto) {
    if (mergedInto.status.statusType !== "COMPLETED") return keepOnMerged(reply, target, mergedInto);
    // The request it was merged into is done as well, and is not theirs to reopen: their own new one.
    if (reply.messageOnly) return add(reply, target, { action: "KEEP", notify: true });
    if (!reply.mayCreate || (await reply.mayCreate())) return followUp(reply, target);
    return add(reply, target, { action: "KEEP", notify: true });
  }
  if (reply.messageOnly) return add(reply, target, { action: "KEEP", notify: true });
  let outcome: ReplyOutcome = replyOutcome(target, settings, { by: "REQUESTER", byEmail: reply.channel === "email" }, reply.at ?? new Date());
  if (outcome.action === "NEW_REQUEST" && reply.mayCreate && !(await reply.mayCreate())) outcome = { action: "KEEP", notify: true };
  return outcome.action === "NEW_REQUEST" ? followUp(reply, target) : add(reply, target, outcome);
}

async function add(reply: Reply, target: Target, outcome: ReplyOutcome): Promise<ReplyResult> {
  await addComment(
    target.id,
    {
      kind: "REQUESTER_MESSAGE",
      body: reply.body,
      bodyHtml: reply.bodyHtml,
      outcome,
      ...(reply.channel === "email" ? { byEmail: true, authorEmail: reply.email, emailMessageId: reply.emailMessageId } : {}),
    },
    reply.actor,
    reply.files,
    reply.pictures,
  );
  return { requestId: target.id, number: target.number, did: outcome.action === "MOVE" && outcome.reopen ? "REOPENED" : "ADDED" };
}

/** Their request was merged into someone else's: the words stay on theirs, and the other's technician is told in a private note. */
async function keepOnMerged(reply: Reply, own: Target, into: Target): Promise<ReplyResult> {
  const settings = await getSetting("requests");
  const result = await add(reply, own, { action: "KEEP", notify: false });
  const count = reply.files.length + (reply.pictures?.length ?? 0);
  const files = count ? `\n\n(${count === 1 ? "1 file is" : `${count} files are`} on ${formatRef(own, settings)}.)` : "";
  const words = withPictures(reply.body, htmlFor(reply.body, reply.bodyHtml, { pictures: true }), {}).body;
  await addComment(into.id, { kind: "NOTE", isPublic: false, body: `${reply.actor.name} replied on ${formatRef(own, settings)}, which was merged into this request:\n\n${words}${files}` }, SYSTEM_ACTOR);
  return result;
}

/**
 * A new request for a late reply: the old one's subject, category, group, technician and site (those
 * still in use), the reply as its description, and everyone who was kept informed. It is the old
 * requester's, also when someone copied on the old one wrote; the writer is then kept informed. When
 * the old requester's account is switched off, it is the writer's own.
 */
async function followUp(reply: Reply, old: Target): Promise<ReplyResult> {
  const requesterId = old.requester.isActive ? old.requester.id : reply.actor.id;
  if (!requesterId) return add(reply, old, { action: "KEEP", notify: true });
  const owner = await db.user.findUniqueOrThrow({ where: { id: requesterId }, select: { email: true } });
  // The writer first, so the limit on people kept informed never leaves them out.
  const informed = [...new Set([reply.email, ...old.emailsToNotify, ...(reply.copyTo ?? [])].map((e) => e.trim().toLowerCase()))].filter((e) => z.email().safeParse(e).success && e !== owner.email.toLowerCase());
  const { set: carried } = await activeSettable(db, {
    categoryId: old.categoryId,
    subCategoryId: old.subCategoryId,
    itemId: old.itemId,
    groupId: old.groupId,
    technicianId: old.technicianId,
    siteId: old.siteId,
  });
  if (!carried.categoryId) carried.subCategoryId = null;
  if (!carried.subCategoryId) carried.itemId = null;
  // A description holds no pictures: they come along as files.
  const pictures = reply.pictures ?? [];
  const { body, bodyHtml } = withPictures(reply.body.trim(), htmlFor(reply.body.trim(), reply.bodyHtml, { pictures: true }), {});
  if (!body && !pictures.length && !reply.files.length) throw new RequestError("Write a message.", { body: ["Write a message."] });
  const description = body || "(no text; see the attached files)";
  try {
    const created = await createRequest(
      { kind: "INCIDENT", subject: old.subject, description, requesterId, emailsToNotify: informed.slice(0, 20), ...carried },
      reply.actor,
      {
        source: reply.channel,
        // Whatever a form would ask for: the reply is all there is, and it must not be refused.
        audience: "system",
        files: [...reply.files, ...pictures.map((p) => p.file)],
        html: bodyHtml ? { description: bodyHtml } : undefined,
        followUpOf: { id: old.id, writer: reply.email },
        ...(reply.channel === "email" ? { email: { to: reply.emailTo ?? [], cc: reply.emailCc ?? [], refusedFiles: reply.refusedFiles } } : {}),
      },
    );
    return { requestId: created.id, number: created.number, did: "CREATED" };
  } catch (err) {
    // Two late replies at once: the other one made the request, and this one joins it.
    if (err instanceof FollowUpExistsError) return takeReply({ ...reply, requestId: err.requestId });
    // A business rule refused it: the reply stays on the old request and the technician hears of it.
    if (err instanceof RequestError) return add(reply, old, { action: "KEEP", notify: true });
    await removeFiles([...reply.files, ...pictures.map((p) => p.file)]);
    throw err;
  }
}
