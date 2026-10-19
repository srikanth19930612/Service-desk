// Turns received emails into new requests or replies on existing ones.
import { activeFilterRules, FILTER_KIND_LABEL, matchFilter } from "@/lib/mail/filter";
import type { EmailMessage } from "@/generated/prisma/client";
import { db } from "@/lib/db";
import { defaultFrom, requestIdFromReferences } from "@/lib/mail/outbox";
import { getSetting } from "@/lib/settings";
import type { StoredFile } from "@/lib/storage";
import { numberFromSubject } from "./ref";
import { loopReason, splitQuoted, stripQuotedReply } from "./email-utils";
import { loadUserContext } from "@/lib/auth/user-context";
import { allowedOnCreate, applyCommandsToRequest, noteSkipped, resolveCommands, type Skipped } from "./email-command-apply";
import { parseEmailCommands } from "./email-commands";
import { addComment, createRequest, type Actor } from "./service";

const OWN_ADDRESSES = () =>
  [defaultFrom().match(/<([^>]+)>/)?.[1] ?? defaultFrom(), process.env.IMAP_USER ?? ""]
    .map((a) => a.trim().toLowerCase())
    .filter((a) => a.includes("@"));

/**
 * Finds the request an email replies to, trying in order:
 * 1. an outbound email of ours whose Message-ID appears in In-Reply-To / References,
 * 2. the request thread root id in those headers,
 * 3. a reference tag such as [INC-42] in the subject.
 */
async function findRequestForEmail(msg: EmailMessage, settings: { incidentPrefix: string; servicePrefix: string }) {
  const include = { status: true, requester: true } as const;
  const ids = `${msg.inReplyTo ?? ""} ${msg.references ?? ""}`.match(/<[^<>\s]+>/g) ?? [];
  if (ids.length) {
    const ours = await db.emailMessage.findFirst({
      where: { direction: "OUTBOUND", entityType: "Request", messageId: { in: ids } },
      orderBy: { createdAt: "desc" },
      select: { entityId: true },
    });
    if (ours?.entityId) {
      const r = await db.request.findUnique({ where: { id: ours.entityId }, include });
      if (r) return r;
    }
  }
  const rootId = requestIdFromReferences(msg.inReplyTo, msg.references);
  if (rootId) {
    const r = await db.request.findUnique({ where: { id: rootId }, include });
    if (r) return r;
  }
  const number = numberFromSubject(msg.subject, settings);
  return number ? db.request.findUnique({ where: { number }, include }) : null;
}

/** The entity type of our outbound email this message replies to, when it is not a request. */
async function otherEntityReply(msg: EmailMessage) {
  const ids = `${msg.inReplyTo ?? ""} ${msg.references ?? ""}`.match(/<[^<>\s]+>/g) ?? [];
  if (!ids.length) return null;
  const ours = await db.emailMessage.findFirst({
    where: { direction: "OUTBOUND", messageId: { in: ids }, entityType: { not: null } },
    orderBy: { createdAt: "desc" },
    select: { entityType: true },
  });
  return ours?.entityType && ours.entityType !== "Request" ? ours.entityType.toLowerCase() : null;
}

export async function processInboundEmails(batch = 50) {
  const messages = await db.emailMessage.findMany({
    where: { direction: "INBOUND", status: "RECEIVED" },
    orderBy: { createdAt: "asc" },
    take: batch,
  });
  let processed = 0;
  for (const msg of messages) {
    try {
      const result = await processOne(msg);
      await db.emailMessage.update({
        where: { id: msg.id },
        data: result.ignored
          ? { status: "IGNORED", note: result.ignored }
          : { status: "PROCESSED", entityType: "Request", entityId: result.requestId },
      });
      processed++;
    } catch (err) {
      await db.emailMessage.update({
        where: { id: msg.id },
        data: { status: "FAILED", note: String(err instanceof Error ? err.message : err).slice(0, 1000) },
      });
    }
  }
  return { processed };
}

async function processOne(msg: EmailMessage): Promise<{ requestId?: string; ignored?: string }> {
  const loop = loopReason(msg, OWN_ADDRESSES());
  if (loop) return { ignored: loop };

  // Replies to problem, change, release or knowledge-base emails are not new requests.
  const other = await otherEntityReply(msg);
  if (other) return { ignored: `Reply to a ${other} email; not turned into a request.` };

  const settings = await getSetting("requests");
  const headers = (msg.headers ?? {}) as { fromName?: string | null; attachments?: StoredFile[] };
  const files = headers.attachments ?? [];
  const from = msg.fromAddress.toLowerCase();
  const sender = await db.user.findUnique({ where: { email: from } });

  // Email commands: only for active technicians, and only when switched on. From anyone else
  // the text stays as it is and nothing is applied.
  const commandUser = settings.emailCommands && sender?.userType === "TECHNICIAN" && sender.isActive ? await loadUserContext(sender.id) : null;
  // Commands come only from what the technician wrote now, never from quoted or forwarded
  // text below it, which may have been written by someone else.
  const { fresh, quoted } = splitQuoted(msg.textBody ?? "");
  const parsed = commandUser ? parseEmailCommands(msg.subject, fresh, { marker: settings.emailCommandMarker, delimiter: settings.emailCommandDelimiter }) : null;
  const subjectText = parsed ? parsed.subject : msg.subject;
  const bodyText = parsed ? [parsed.body, quoted].filter(Boolean).join("\n\n") : (msg.textBody ?? "");

  // 1. Reply to an existing request?
  const existing = await findRequestForEmail(msg, settings);

  if (existing && !existing.isDeleted) {
    const allowed =
      from === existing.requester.email.toLowerCase() ||
      existing.emailsToNotify.map((e) => e.toLowerCase()).includes(from) ||
      sender?.userType === "TECHNICIAN";
    const completedAt = existing.closedAt ?? existing.resolvedAt;
    const completed = existing.status.statusType === "COMPLETED";
    const pastReopenWindow = Boolean(completed && completedAt && (Date.now() - completedAt.getTime()) / 86_400_000 > settings.reopenWithinDays);
    // A requester's reply cannot reopen a request in a status not listed (technicians' replies
    // are notes and never reopen). Such a reply raises a new request when email may raise one;
    // otherwise it is still kept on the request, which it does not reopen.
    const statusBlocked =
      completed &&
      sender?.userType !== "TECHNICIAN" &&
      (settings.reopenFromStatusIds.length > 0 ? !settings.reopenFromStatusIds.includes(existing.statusId) : existing.status.systemKey === "canceled");
    const tooOld = pastReopenWindow || (statusBlocked && settings.createFromEmail && !matchFilter(await activeFilterRules(), { from, subject: msg.subject }));
    if (allowed && !tooOld) {
      const actor: Actor = sender ? { id: sender.id, name: sender.name, type: "user" } : { id: null, name: from, type: "user" };
      const stripped = stripQuotedReply(bodyText);
      // An email that only carried commands adds no empty note.
      if (stripped || files.length || !parsed?.commands.length) {
        const body = stripped || "(empty message)";
        await addComment(
          existing.id,
          sender?.userType === "TECHNICIAN"
            ? { kind: "NOTE", body, isPublic: true, emailMessageId: msg.messageId ?? undefined }
            : { kind: "REQUESTER_MESSAGE", body, authorEmail: from, emailMessageId: msg.messageId ?? undefined },
          actor,
          files,
        );
      }
      if (parsed && commandUser && (parsed.commands.length || parsed.ignoredCount)) {
        const resolved = await resolveCommands(parsed.commands, existing);
        const skipped = await applyCommandsToRequest(existing.id, resolved, commandUser, actor);
        if (parsed.ignoredCount) skipped.push({ raw: `${parsed.ignoredCount} more`, reason: "At most 30 commands are read from one email." });
        await noteSkipped(existing.id, skipped, actor);
      }
      return { requestId: existing.id };
    }
    // Otherwise fall through and raise a new request.
  }

  // 2. New request.
  if (!settings.createFromEmail) return { ignored: "Creating requests from email is turned off" };
  const blocked = matchFilter(await activeFilterRules(), { from, subject: msg.subject });
  if (blocked) return { ignored: `Blocked by the mail filter (${FILTER_KIND_LABEL[blocked.kind].toLowerCase()} "${blocked.value}")` };
  let requester = sender;
  if (!requester) {
    if (!settings.acceptUnknownSenders) return { ignored: "Sender is not a known user" };
    requester = await db.user.create({
      data: {
        email: from,
        name: headers.fromName?.trim() || from.split("@")[0],
        userType: "REQUESTER",
        // Created from email: no portal sign-in until an admin enables it.
        loginEnabled: false,
        roles: { create: { role: { connect: { name: "Requester" } } } },
      },
    });
  }
  if (!requester.isActive) return { ignored: "Sender account is inactive" };

  const own = OWN_ADDRESSES();
  const actor: Actor = { id: requester.id, name: requester.name, type: "user" };
  let commandFields: Record<string, string> = {};
  let customFields: Record<string, string> = {};
  let skipped: Skipped[] = [];
  if (parsed && commandUser && parsed.commands.length) {
    const resolved = await resolveCommands(parsed.commands);
    const allowedFields = allowedOnCreate(resolved, commandUser);
    commandFields = allowedFields.patch;
    customFields = resolved.custom;
    skipped = [...resolved.skipped, ...allowedFields.skipped];
  }
  if (parsed?.ignoredCount) skipped.push({ raw: `${parsed.ignoredCount} more`, reason: "At most 30 commands are read from one email." });
  const created = await createRequest(
    {
      kind: "INCIDENT",
      subject: subjectText.replace(/^((re|fw|fwd):\s*)+/i, "").slice(0, 250) || "(no subject)",
      description: bodyText,
      requesterId: requester.id,
      emailsToNotify: msg.ccAddresses.filter((a) => !own.includes(a) && a !== from).slice(0, 20),
      ...commandFields,
      ...(Object.keys(customFields).length ? { customFields } : {}),
    },
    actor,
    { source: "email", files },
  );
  await noteSkipped(created.id, skipped, actor);
  return { requestId: created.id };
}
