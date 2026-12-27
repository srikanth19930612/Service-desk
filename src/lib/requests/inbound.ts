// Turns received emails into new requests or replies on existing ones.
import { activeFilterRules, FILTER_KIND_LABEL, matchFilter } from "@/lib/mail/filter";
import type { EmailMessage } from "@/generated/prisma/client";
import { db } from "@/lib/db";
import { appUrl, requestIdFromReferences } from "@/lib/mail/outbox";
import { notifyEvent } from "@/lib/notify-event";
import { NOTIFY_INCLUDE, notifyRequest } from "./notify";
import { getSetting } from "@/lib/settings";
import type { StoredFile } from "@/lib/storage";
import { numberFromSubject } from "./ref";
import { loopReason, programAnswer, splitQuoted, stripQuotedReply, viaMailingList } from "./email-utils";
import { loadUserContext } from "@/lib/auth/user-context";
import { allowedOnCreate, applyCommandsToRequest, noteSkipped, resolveCommands, type Skipped } from "./email-command-apply";
import { parseEmailCommands } from "./email-commands";
import { addComment, createRequest, type Actor } from "./service";
import { takeReply } from "./follow-up";
import { replyOutcome } from "./reopen";
import { linkRequestAsset } from "@/lib/cmdb/links";
import { ownAddresses } from "@/lib/mail/server";
import type { BounceReport } from "@/lib/mail/bounce";
import { REFUSED_START, refusedForSender, refusedForTechnician, type RefusedFile } from "@/lib/mail/refused-files";
import { takeBounce } from "@/lib/mail/undelivered";
import { senderRefusal, type SenderAuth } from "@/lib/mail/sender-auth";
import { customerIdForEmail } from "@/lib/customers/service";

/**
 * Finds the request an email replies to, trying in order:
 * 1. an outbound email of ours whose Message-ID appears in In-Reply-To / References,
 * 2. the request thread root id in those headers,
 * 3. (Phase 401) an email we received whose Message-ID is there: a reply, from a mail program, to
 *    the email that made the request or to one that joined it. Of several, the first received, so a
 *    thread split in two before this phase goes on in its first request;
 * 4. a reference tag such as [INC-42] in the subject.
 * `copied` is who the email replied to went to (3 only): they are part of the conversation.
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
  if (ids.length) {
    const received = await db.emailMessage.findFirst({
      where: { direction: "INBOUND", entityType: "Request", messageId: { in: ids }, id: { not: msg.id }, entityId: { not: null } },
      orderBy: { createdAt: "asc" },
      select: { entityId: true, fromAddress: true, toAddresses: true, ccAddresses: true },
    });
    if (received?.entityId) {
      const r = await db.request.findUnique({ where: { id: received.entityId }, include });
      if (r) return { ...r, copied: [received.fromAddress, ...received.toAddresses, ...received.ccAddresses] };
    }
  }
  const number = numberFromSubject(msg.subject, settings);
  return number ? db.request.findUnique({ where: { number }, include }) : null;
}

/** The record of our outbound email this message replies to, when it is not a request. */
async function otherEntityReply(msg: EmailMessage) {
  const ids = `${msg.inReplyTo ?? ""} ${msg.references ?? ""}`.match(/<[^<>\s]+>/g) ?? [];
  if (!ids.length) return null;
  const ours = await db.emailMessage.findFirst({
    where: { direction: "OUTBOUND", messageId: { in: ids }, entityType: { not: null } },
    orderBy: { createdAt: "desc" },
    select: { entityType: true, entityId: true },
  });
  return ours?.entityType && ours.entityType !== "Request" ? { type: ours.entityType.toLowerCase(), id: ours.entityId } : null;
}

/** Problem emails (automatic ones, and those sent with "Send notification"). */
const PROBLEM_EMAIL_TYPES = new Set(["problem", "problemnotification"]);

/**
 * A reply to one of a problem's emails: kept on the problem as a response (its text only;
 * attachments are not shown there) and its technician hears of it, unless they sent it.
 */
async function problemResponse(msg: EmailMessage, problemId: string, bodyText: string, fromName: string | null) {
  const problem = await db.problem.findUnique({ where: { id: problemId }, select: { id: true, number: true, title: true, isDeleted: true, technician: { select: { email: true, isActive: true } } } });
  if (!problem || problem.isDeleted) return null;
  const from = msg.fromAddress.toLowerCase();
  if (problem.technician?.isActive && problem.technician.email.toLowerCase() !== from) {
    const ref = `${(await getSetting("itsm")).problemPrefix}${problem.number}`;
    await notifyEvent(
      db,
      "problem.response.technician",
      { "problem.ref": ref, "problem.title": problem.title, "comment.body": stripQuotedReply(bodyText).slice(0, 5000), "actor.name": fromName?.trim() || from },
      [problem.technician.email],
      { entityType: "Problem", entityId: problem.id, link: { label: "Open the problem", url: `${appUrl()}/problems/${problem.number}?tab=conversations` } },
    );
  }
  return problem.id;
}

/**
 * "New request by email rejected": the sender hears why, at most once per email and once an
 * hour per sender. Only for reasons a person can act on; never for loops (checked before),
 * automated senders or mail the filter blocked (mostly spam, often with forged senders).
 */
async function tellRejected(msg: EmailMessage, reason: string) {
  const from = msg.fromAddress.toLowerCase();
  if (!from.includes("@") || viaMailingList(msg)) return;
  const already = await db.emailMessage.count({
    where: { direction: "OUTBOUND", entityType: "EmailRejection", OR: [{ entityId: msg.id }, { toAddresses: { has: from }, createdAt: { gt: new Date(Date.now() - 3_600_000) } }] },
  });
  if (already) return;
  // Tagged with its own type: a reply to it is ignored, so it can never earn another one.
  await notifyEvent(db, "request.email_rejected.sender", { "email.subject": msg.subject.slice(0, 200), "email.reason": reason.toLowerCase() }, [from], { entityType: "EmailRejection", entityId: msg.id, link: null, autoReply: true });
}

/**
 * "Email reply received": the person who replied by email hears that it was added, at most
 * once an hour per request. Sent as an automatic answer.
 */
/** Phase 439: whether the "reopened" mail went to this address since `since` (its rule may be off, and a copied person never gets it). */
const toldOfReopening = async (requestId: string, to: string, since: Date) =>
  (await db.emailMessage.count({
    where: { direction: "OUTBOUND", entityType: "Request", entityId: requestId, notificationEvent: { in: ["request.reopened.requester", "request.reopened_from_cancel.requester"] }, toAddresses: { has: to.toLowerCase() }, createdAt: { gte: since } },
  })) > 0;

async function sendReplyReceipt(requestId: string, to: string, refusedFiles: RefusedFile[] = []) {
  // Phase 504: a file that was not taken is told once an hour too, whatever plain receipt went before.
  const recent = await db.emailMessage.count({
    where: { direction: "OUTBOUND", entityType: "Request", entityId: requestId, notificationEvent: "request.reply_receipt.requester", createdAt: { gt: new Date(Date.now() - 3_600_000) }, ...(refusedFiles.length ? { textBody: { contains: REFUSED_START } } : {}) },
  });
  if (recent) return;
  const full = await db.request.findUnique({ where: { id: requestId }, include: NOTIFY_INCLUDE });
  if (!full) return;
  await notifyRequest(db, "request.reply_receipt.requester", full, [to], await getSetting("requests"), {}, { autoReply: true, lastLine: refusedForSender(refusedFiles) });
}

/** Phase 504: an internal note naming the files a mail lost, so the technician can ask for them. */
async function noteRefusedFiles(requestId: string, files: RefusedFile[]) {
  const body = refusedForTechnician(files);
  if (body) await db.requestComment.create({ data: { requestId, kind: "NOTE", isPublic: false, body } });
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
          : result.problemId
            ? { status: "PROCESSED", entityType: "ProblemResponse", entityId: result.problemId }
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

async function processOne(msg: EmailMessage): Promise<{ requestId?: string; problemId?: string; ignored?: string }> {
  // The desk's own addresses (Setup > Mail addresses): never a sender of requests, never copied.
  const own = await ownAddresses();
  const mail = await getSetting("mail");
  // Phase 338: the automatic senders listed in Setup (monitoring alerts) still raise requests.
  // Phase 449: a returned mail is no request, but it says that one of ours did not arrive.
  const report = ((msg.headers ?? {}) as { bounce?: BounceReport }).bounce;
  if (report) {
    const said = await takeBounce(report);
    if (said) return { ignored: said };
  }
  const loop = loopReason(msg, own, mail.automatedSenders);
  if (loop) return { ignored: loop };

  // Phase 161 (SEC-02): a forged From line must not post as a requester or a technician. The
  // receiving server's DMARC, DKIM and SPF results, kept when the mail was stored, decide.
  const auth = ((msg.headers ?? {}) as { senderAuth?: SenderAuth }).senderAuth ?? "none";
  const refused = senderRefusal(auth, mail.senderCheck);
  if (refused) return { ignored: refused };

  // Replies to problem, change, release or knowledge-base emails are not new requests.
  const other = await otherEntityReply(msg);
  const headers = (msg.headers ?? {}) as { fromName?: string | null; attachments?: StoredFile[]; refusedFiles?: RefusedFile[] };
  const refusedFiles = headers.refusedFiles ?? [];
  if (other && PROBLEM_EMAIL_TYPES.has(other.type) && other.id) {
    const problemId = await problemResponse(msg, other.id, msg.textBody ?? "", headers.fromName ?? null);
    if (problemId) return { problemId };
  }
  if (other) return { ignored: `Reply to a ${other.type} email; not turned into a request.` };

  const settings = await getSetting("requests");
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
    // Phase 401: and whoever the request's first email, or the email this one replies to, went to.
    const copied = "copied" in existing && Array.isArray(existing.copied) ? existing.copied : [];
    const allowed =
      from === existing.requester.email.toLowerCase() ||
      existing.emailsToNotify.map((e) => e.toLowerCase()).includes(from) ||
      [...existing.emailTo, ...existing.emailCc, ...copied].map((e) => e.toLowerCase()).includes(from) ||
      sender?.userType === "TECHNICIAN";
    // What the reply does follows the request settings (see ./reopen and ./follow-up).
    // Phase 439: a technician who raised the request writes on it as its requester does.
    const technician = sender?.userType === "TECHNICIAN" && sender.id !== existing.requesterId;
    if (allowed) {
      const actor: Actor = sender ? { id: sender.id, name: sender.name, type: "user" } : { id: null, name: from, type: "user" };
      const stripped = stripQuotedReply(bodyText);
      let landed = existing.id;
      const began = new Date();
      // An email that only carried commands adds no empty note.
      if (stripped || files.length || !parsed?.commands.length) {
        const body = stripped || "(empty message)";
        if (technician) {
          const outcome = programAnswer(msg) ? ({ action: "KEEP", notify: true } as const) : replyOutcome(existing, settings, { by: "TECHNICIAN", byEmail: true }, msg.createdAt);
          await addComment(existing.id, { kind: "NOTE", body, isPublic: true, emailMessageId: msg.messageId ?? undefined, byEmail: true, outcome }, actor, files);
        } else {
          const reply = await takeReply({
            requestId: existing.id,
            actor,
            email: from,
            body,
            files,
            channel: "email",
            at: msg.createdAt,
            messageOnly: programAnswer(msg),
            // A new request is raised only when email may raise one here.
            mayCreate: async () => settings.createFromEmail && !matchFilter(await activeFilterRules(), { from, subject: msg.subject }),
            emailMessageId: msg.messageId ?? undefined,
            emailTo: msg.toAddresses,
            emailCc: msg.ccAddresses,
            copyTo: msg.ccAddresses.filter((a) => !own.includes(a)),
            refusedFiles,
          });
          landed = reply.requestId;
          // A new request has a mail of its own; so has a reopened one, where the writer got it.
          if (reply.did !== "CREATED" && !viaMailingList(msg) && !programAnswer(msg) && (refusedFiles.length || !(reply.did === "REOPENED" && (await toldOfReopening(landed, from, began))))) await sendReplyReceipt(landed, from, refusedFiles);
        }
      }
      await noteRefusedFiles(landed, refusedFiles);
      if (parsed && commandUser && (parsed.commands.length || parsed.ignoredCount)) {
        const resolved = await resolveCommands(parsed.commands, existing);
        const skipped = await applyCommandsToRequest(existing.id, resolved, commandUser, actor);
        if (parsed.ignoredCount) skipped.push({ raw: `${parsed.ignoredCount} more`, reason: "At most 30 commands are read from one email." });
        await noteSkipped(existing.id, skipped, actor);
      }
      return { requestId: landed };
    }
    // Someone who has no part in that request: their mail is a new request of their own.
  }

  // 2. New request.
  if (!settings.createFromEmail) {
    await tellRejected(msg, "Requests are not logged from email");
    return { ignored: "Creating requests from email is turned off" };
  }
  const blocked = matchFilter(await activeFilterRules(), { from, subject: msg.subject });
  if (blocked) return { ignored: `Blocked by the mail filter (${FILTER_KIND_LABEL[blocked.kind].toLowerCase()} "${blocked.value}")` };
  let requester = sender;
  if (!requester) {
    if (!settings.acceptUnknownSenders) {
      await tellRejected(msg, "Your address is not known to the service desk");
      return { ignored: "Sender is not a known user" };
    }
    requester = await db.user.create({
      data: {
        email: from,
        name: headers.fromName?.trim() || from.split("@")[0],
        userType: "REQUESTER",
        // Created from email: no portal sign-in until an admin enables it.
        loginEnabled: false,
        // Phase 421: someone who writes from a customer's mail domain belongs to that customer.
        customerId: await customerIdForEmail(db, from),
        roles: { create: { role: { connect: { name: "Requester" } } } },
      },
    });
  }
  if (!requester.isActive) {
    await tellRejected(msg, "Your account is not active");
    return { ignored: "Sender account is inactive" };
  }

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
    { source: "email", files, email: { to: msg.toAddresses, cc: msg.ccAddresses, messageId: msg.messageId, subject: msg.subject, refusedFiles } },
  );
  await noteRefusedFiles(created.id, refusedFiles);
  await noteSkipped(created.id, skipped, actor);
  // Portal setting: the requester's own assets are included with requests raised by email.
  if ((await getSetting("portal")).emailAssets) {
    const assets = await db.asset.findMany({ where: { userId: requester.id, isDeleted: false }, orderBy: { tag: "asc" }, take: 20, select: { id: true } });
    for (const a of assets) await linkRequestAsset(created.id, a.id, actor, true);
  }
  return { requestId: created.id };
}
