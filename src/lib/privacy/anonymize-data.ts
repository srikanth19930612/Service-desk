// Phase 252: the reference's Privacy Settings. Which fields hold personal information (PII) and
// are erased, and anonymizing a person. We cannot delete people (requests, history and approvals
// refer to them), so the person stays, inactive, under another name; the reference deletes them.
import type { Prisma } from "@/generated/prisma/client";
import { audit } from "@/lib/audit";
import { hasSetupRights } from "@/lib/auth/setup-rights";
import { db } from "@/lib/db";
import { parseQuestions } from "@/lib/requests/catalog";
import { CUSTOM_PREFIX } from "@/lib/requests/custom-fields";
import { recordHistory } from "@/lib/requests/history";
import { getSetting, saveSetting } from "@/lib/settings";
import { removeAvatarFile } from "@/lib/avatar-store";
import { removeFiles, type StoredFile } from "@/lib/storage";
import { logPii, listOf } from "./pii-log";
import { anonymizedEmail, CLEARED_DETAILS, eraseAnswers, randomName, scrubFieldChanges, scrubUserChanges, withoutKeys } from "./anonymize";

export class PrivacyError extends Error {}

/** A template question that holds PII: `ref` is "templateId:questionId". */
export type PiiQuestion = { ref: string; template: string; label: string; erase: boolean };

/** The fields marked as holding PII, with whether each is erased when a person is anonymized. */
export async function piiFields() {
  const requestFields = await db.customField.findMany({ where: { holdsPii: true }, orderBy: [{ sortOrder: "asc" }, { label: "asc" }], select: { id: true, label: true, isActive: true, eraseOnAnonymize: true } });
  const userFields = await db.recordField.findMany({ where: { module: "USER", holdsPii: true }, orderBy: [{ sortOrder: "asc" }, { label: "asc" }], select: { id: true, label: true, isActive: true, eraseOnAnonymize: true } });
  const templates = await db.requestTemplate.findMany({ orderBy: { name: "asc" }, select: { id: true, name: true, questions: true } });
  const questions: PiiQuestion[] = templates.flatMap((t) =>
    parseQuestions(t.questions)
      .filter((q) => q.pii)
      .map((q) => ({ ref: `${t.id}:${q.id}`, template: t.name, label: q.label, erase: Boolean(q.erase) })),
  );
  return { requestFields, userFields, questions };
}

type ErasurePick = { requestFieldIds: string[]; userFieldIds: string[]; questionRefs: string[] };

/**
 * Sets which PII fields are erased (fields not marked as holding PII are left alone) and returns
 * what changed, as PII log lines. Only the flags that change are written.
 */
async function applyErasure(tx: Prisma.TransactionClient, pick: ErasurePick) {
  const lines: string[] = [];
  const say = (what: string, on: boolean) => lines.push(`${what} ${on ? "will be erased" : "will no longer be erased"} when a person is anonymized.`);
  const requestIds = new Set(pick.requestFieldIds);
  for (const f of await tx.customField.findMany({ where: { holdsPii: true }, orderBy: { label: "asc" }, select: { id: true, label: true, eraseOnAnonymize: true } })) {
    const next = requestIds.has(f.id);
    if (next === f.eraseOnAnonymize) continue;
    await tx.customField.update({ where: { id: f.id }, data: { eraseOnAnonymize: next } });
    say(`Request field "${f.label}"`, next);
  }
  const userIds = new Set(pick.userFieldIds);
  for (const f of await tx.recordField.findMany({ where: { module: "USER", holdsPii: true }, orderBy: { label: "asc" }, select: { id: true, label: true, eraseOnAnonymize: true } })) {
    const next = userIds.has(f.id);
    if (next === f.eraseOnAnonymize) continue;
    await tx.recordField.update({ where: { id: f.id }, data: { eraseOnAnonymize: next } });
    say(`User field "${f.label}"`, next);
  }
  const refs = new Set(pick.questionRefs);
  for (const t of await tx.requestTemplate.findMany({ orderBy: { name: "asc" }, select: { id: true, name: true, questions: true } })) {
    const questions = parseQuestions(t.questions);
    if (!questions.some((q) => q.pii)) continue;
    const next = questions.map((q) => (q.pii ? { ...q, erase: refs.has(`${t.id}:${q.id}`) } : q));
    const changed = next.filter((q, i) => Boolean(q.erase) !== Boolean(questions[i].erase));
    if (!changed.length) continue;
    await tx.requestTemplate.update({ where: { id: t.id }, data: { questions: next } });
    for (const q of changed) say(`Question "${q.label}" in "${t.name}"`, Boolean(q.erase));
  }
  return lines;
}

const privacyLog = (message: string, actorId: string | null) => ({ message, module: "Admin", subModule: "Privacy settings", action: "Update", actorId });

/** Saves which PII fields are erased, logging each change in the PII log. */
export async function saveErasure(pick: ErasurePick, actorId: string | null = null) {
  return db.$transaction(async (tx) => {
    const lines = await applyErasure(tx, pick);
    for (const line of lines) await logPii(privacyLog(line, actorId), tx);
    return lines.length;
  });
}

/** Phase 253: Privacy settings saved as one: the switch and the erase choices, with their PII log entries. */
export async function savePrivacySettings(input: ErasurePick & { anonymize: boolean }, actorId: string) {
  return db.$transaction(async (tx) => {
    const was = await getSetting("privacy", tx);
    const lines: string[] = [];
    if (was.anonymize !== input.anonymize) {
      await saveSetting("privacy", { anonymize: input.anonymize }, tx);
      lines.push(`Anonymizing people turned ${input.anonymize ? "on" : "off"}.`);
    }
    lines.push(...(await applyErasure(tx, input)));
    for (const line of lines) await logPii(privacyLog(line, actorId), tx);
    return lines.length;
  });
}

/** What anonymizing erases: request field keys (with labels), user field keys, and questions per template. */
async function erasure() {
  const requestFields = await db.customField.findMany({ where: { holdsPii: true, eraseOnAnonymize: true }, select: { key: true, label: true } });
  const userFields = await db.recordField.findMany({ where: { module: "USER", holdsPii: true, eraseOnAnonymize: true }, select: { key: true, label: true } });
  const questions = new Map<string, Set<string>>();
  for (const t of await db.requestTemplate.findMany({ select: { id: true, questions: true } })) {
    const ids = parseQuestions(t.questions).filter((q) => q.pii && q.erase).map((q) => q.id);
    if (ids.length) questions.set(t.id, new Set(ids));
  }
  return { requestFields, userFields, questions };
}

/** The last active person with Setup rights cannot be anonymized: nobody could run Setup afterwards. */
async function lastAdministrator(userId: string) {
  const people = await db.user.findMany({
    where: { isActive: true, anonymizedAt: null, OR: [{ id: userId }, { roles: { some: {} } }] },
    select: { id: true, roles: { select: { role: { select: { permissions: { select: { module: true, action: true, scope: true } } } } } } },
  });
  const admins = people.filter((p) => hasSetupRights(p.roles.flatMap((r) => r.role.permissions)));
  return admins.some((p) => p.id === userId) && admins.length === 1;
}

/** Columns holding mail addresses: lists, and single addresses. Fixed names, never user input. */
const ADDRESS_LISTS = [
  ["EmailMessage", "toAddresses"],
  ["EmailMessage", "ccAddresses"],
  ["EmailMessage", "bccAddresses"],
  ["RequestComment", "toAddresses"],
  ["RequestComment", "ccAddresses"],
  ["Request", "emailsToNotify"],
  ["Request", "emailTo"],
  ["Request", "emailCc"],
  ["Contract", "emailsToNotify"],
  ["MaintenanceSchedule", "emailsToNotify"],
] as const;
const ADDRESSES = [
  ["EmailMessage", "fromAddress"],
  ["RequestComment", "authorEmail"],
] as const;

/**
 * Replaces an address wherever mail addresses are stored: mail, replies and notes, and notify
 * lists (case aside, and also written as "Name <address>").
 */
async function replaceAddress(tx: Prisma.TransactionClient, from: string, to: string) {
  const old = from.toLowerCase();
  const tail = `<${old}>`;
  // $1 the address, $2 it in angle brackets, $3 the new one.
  const match = (c: string) => `(lower(${c}) = $1 OR right(lower(${c}), length($2)) = $2)`;
  for (const [table, column] of ADDRESS_LISTS) {
    await tx.$executeRawUnsafe(
      `UPDATE "${table}" SET "${column}" = ARRAY(SELECT CASE WHEN ${match("a")} THEN $3 ELSE a END FROM unnest("${column}") WITH ORDINALITY AS x(a, n) ORDER BY n)
       WHERE EXISTS (SELECT 1 FROM unnest("${column}") AS y(a) WHERE ${match("a")})`,
      old,
      tail,
      to,
    );
  }
  for (const [table, column] of ADDRESSES) {
    await tx.$executeRawUnsafe(`UPDATE "${table}" SET "${column}" = $3 WHERE ${match(`"${column}"`)}`, old, tail, to);
  }
}

/** How a live chat is written onto a request (src/lib/chat/service.ts). */
const CHAT_REQUEST_START = "Raised from a live chat.";
const CHAT_NOTE_START = "Live chat:";

/**
 * Phase 347: live chats. The chats the person asked for are deleted with their messages and files
 * (the files themselves go once the transaction is done, so the caller removes `files`). A chat
 * copied onto a request stays there, but each line by the person (the transcript writes
 * "[time] Name: message") shows their new name. Only text the chat wrote is touched: request
 * descriptions it raised and the notes it added.
 */
async function scrubChats(tx: Prisma.TransactionClient, userId: string, oldName: string | null, newName: string) {
  const chats = await tx.chatSession.findMany({
    where: { OR: [{ requesterId: userId }, { agentId: userId }, { messages: { some: { authorId: userId } } }] },
    select: { id: true, requesterId: true, requestId: true },
  });
  const own = chats.filter((c) => c.requesterId === userId).map((c) => c.id);
  const files = own.length
    ? await tx.attachment.findMany({ where: { chatMessage: { sessionId: { in: own } } }, select: { storageKey: true, fileName: true, mimeType: true, size: true } })
    : [];
  if (own.length) await tx.chatSession.deleteMany({ where: { id: { in: own } } });

  let rewritten = 0;
  const requestIds = [...new Set(chats.map((c) => c.requestId).filter((id): id is string => Boolean(id)))];
  if (oldName && oldName !== newName && requestIds.length) {
    const from = `] ${oldName}: `;
    const to = `] ${newName}: `;
    const swap = (text: string) => text.split(from).join(to);
    for (const r of await tx.request.findMany({ where: { id: { in: requestIds }, description: { startsWith: CHAT_REQUEST_START } }, select: { id: true, description: true, descriptionHtml: true } })) {
      if (!r.description?.includes(from)) continue;
      // Written together, so a formatted description keeps its formatting (a write of the text alone clears it).
      await tx.request.update({ where: { id: r.id }, data: { description: swap(r.description), ...(r.descriptionHtml ? { descriptionHtml: swap(r.descriptionHtml) } : {}) } });
      rewritten++;
    }
    for (const c of await tx.requestComment.findMany({ where: { requestId: { in: requestIds }, body: { startsWith: CHAT_NOTE_START } }, select: { id: true, body: true, bodyHtml: true } })) {
      if (!c.body.includes(from)) continue;
      await tx.requestComment.update({ where: { id: c.id }, data: { body: swap(c.body), ...(c.bodyHtml ? { bodyHtml: swap(c.bodyHtml) } : {}) } });
      rewritten++;
    }
  }
  return { deleted: own.length, files, rewritten };
}

/**
 * Anonymizes a person: their name is replaced (by `name`, or "Anonymized user" and six letters),
 * their address by one no mail reaches, their other details cleared, and they can no longer sign
 * in. The user fields, request fields and template answers marked as PII to erase lose their
 * values, on the person and on every request they raised (trashed and archived ones too), and the
 * history of those requests no longer shows the erased values. Their live chats are deleted, and
 * chat copies on requests show the new name (Phase 347). Running it again finishes an erase
 * that stopped half way; the name given the first time stays.
 */
export async function anonymizeUser(userId: string, actor: { id: string }, name?: string) {
  if (!(await getSetting("privacy")).anonymize) throw new PrivacyError("Turn on anonymizing in Privacy settings first.");
  if (userId === actor.id) throw new PrivacyError("You cannot anonymize yourself.");
  const user = await db.user.findUnique({ where: { id: userId }, select: { email: true, anonymizedAt: true, userType: true } });
  if (!user) throw new PrivacyError("This person no longer exists.");
  if (!user.anonymizedAt && (await lastAdministrator(userId))) throw new PrivacyError("This is the last active person with Setup rights: give someone else those rights first.");
  const subModule = user.userType === "TECHNICIAN" ? "Technicians" : "Requesters";
  let shownAs = "";
  const { requestFields, userFields, questions } = await erasure();
  const userKeys = userFields.map((f) => f.key);
  const newEmail = anonymizedEmail(userId);
  const actorRef = { id: actor.id, type: "user" as const };
  let chatFiles: StoredFile[] = [];
  let pictureKey: string | null = null;

  // 1. The person, their sign-in, their own audit entries and their address in stored mail.
  await db.$transaction(async (tx) => {
    const current = await tx.user.findUniqueOrThrow({ where: { id: userId }, select: { name: true, customFields: true, anonymizedAt: true, avatarKey: true } });
    pictureKey = current.avatarKey;
    const fields = withoutKeys(current.customFields, userKeys);
    shownAs = current.anonymizedAt ? current.name : (name?.trim() || randomName()).slice(0, 120);
    await tx.user.update({
      where: { id: userId },
      data: {
        ...CLEARED_DETAILS,
        ...(current.anonymizedAt ? {} : { name: shownAs, anonymizedAt: new Date() }),
        email: newEmail,
        customFields: fields.values as Prisma.InputJsonValue,
      },
    });
    // Phase 253: the PII log, by the new name only.
    const erasedLabels = userFields.filter((f) => fields.erased.includes(f.key)).map((f) => f.label);
    await logPii(
      current.anonymizedAt
        ? { message: `Erase run again for "${shownAs}".`, module: "Users", subModule, action: "Erase", actorId: actor.id }
        : { message: `${user.userType === "TECHNICIAN" ? "Technician" : "Requester"} anonymized as "${shownAs}"${erasedLabels.length ? `; user fields erased: ${listOf(erasedLabels)}` : ""}.`, module: "Users", subModule, action: "Anonymize", actorId: actor.id },
      tx,
    );
    await tx.session.deleteMany({ where: { userId } });
    // Phase 416: the browsers they signed in from, with the address each was first seen at.
    await tx.knownDevice.deleteMany({ where: { userId } });
    // Phase 417: access reviews they recorded keep their date and counts, under the new name.
    await tx.accessReview.updateMany({ where: { reviewedById: userId }, data: { reviewerName: shownAs } });
    await tx.passwordResetToken.deleteMany({ where: { userId } });
    for (const e of await tx.auditLog.findMany({ where: { entityType: "User", entityId: userId }, select: { id: true, changes: true } })) {
      const s = scrubUserChanges(e.changes, userKeys);
      if (s.touched) await tx.auditLog.update({ where: { id: e.id }, data: { changes: s.changes as Prisma.InputJsonValue } });
    }
    if (user.email.toLowerCase() !== newEmail) await replaceAddress(tx, user.email, newEmail);
    const chats = await scrubChats(tx, userId, current.anonymizedAt ? null : current.name, shownAs);
    chatFiles = chats.files;
    if (chats.deleted) {
      await logPii({ message: `${chats.deleted} live ${chats.deleted === 1 ? "chat" : "chats"} of "${shownAs}" deleted, with their messages and files.`, module: "Users", subModule, action: "Delete", actorId: actor.id }, tx);
    }
    if (chats.rewritten) {
      await logPii({ message: `Name of "${shownAs}" replaced in ${chats.rewritten} live chat ${chats.rewritten === 1 ? "copy" : "copies"} on requests.`, module: "Requests", subModule: "Privacy", action: "Erase", actorId: actor.id }, tx);
    }
    // No values: the entry says what was done, not what was there.
    await audit({ actorId: actor.id, action: "anonymize", entityType: "User", entityId: userId, changes: { erasedUserFields: userFields.map((f) => f.label) } }, tx);
  });
  // The chat files leave storage only once their rows are gone for good.
  if (chatFiles.length) await removeFiles(chatFiles);
  // Phase 360: so does their profile picture (the row no longer points at it).
  await removeAvatarFile(pictureKey);

  // 2. Their requests, a page at a time so one with thousands of requests is no single transaction.
  const keys = requestFields.map((f) => f.key);
  const labelOf = new Map(requestFields.map((f) => [f.key, f.label]));
  const erasedEverywhere = new Set<string>();
  let requests = 0;
  for (let after = ""; ; ) {
    const page = await db.request.findMany({ where: { requesterId: userId, id: { gt: after } }, select: { id: true, templateId: true, customFields: true, answers: true }, orderBy: { id: "asc" }, take: 200 });
    for (const r of page) {
      const qids = (r.templateId && questions.get(r.templateId)) || new Set<string>();
      const cf = withoutKeys(r.customFields, keys);
      const ans = eraseAnswers(r.answers, qids);
      const names = new Set([...keys.map((k) => `${CUSTOM_PREFIX}${k}`), ...[...qids].flatMap((id) => [`answer.${id}`, id])]);
      if (!names.size) continue;
      await db.$transaction(async (tx) => {
        if (cf.erased.length || ans.erased.length) {
          await tx.request.update({ where: { id: r.id }, data: { customFields: cf.values as Prisma.InputJsonValue, ...(ans.answers ? { answers: ans.answers as Prisma.InputJsonValue } : {}) } });
        }
        let scrubbed = 0;
        for (const e of await tx.auditLog.findMany({ where: { entityType: "Request", entityId: r.id }, select: { id: true, changes: true } })) {
          const s = scrubFieldChanges(e.changes, names);
          if (!s.touched) continue;
          await tx.auditLog.update({ where: { id: e.id }, data: { changes: s.changes as Prisma.InputJsonValue } });
          scrubbed++;
        }
        const labels = [...cf.erased.map((k) => labelOf.get(k) ?? k), ...ans.erased];
        if (labels.length || scrubbed) {
          requests++;
          for (const l of labels) erasedEverywhere.add(l);
          await recordHistory(tx, r.id, actorRef, "privacy.erased", {
            changes: [{ field: "privacy.erased", label: "Personal information erased", from: null, to: labels.length ? labels.join(", ") : "Earlier values in this history" }],
          });
        }
      });
    }
    if (page.length < 200) break;
    after = page[page.length - 1].id;
  }
  if (requests) {
    const what = erasedEverywhere.size ? listOf([...erasedEverywhere]) : "earlier values in their history";
    await logPii({ message: `Personal information erased from ${requests} ${requests === 1 ? "request" : "requests"} of "${shownAs}": ${what}.`, module: "Requests", subModule: "Privacy", action: "Erase", actorId: actor.id });
  }
  return { requests };
}
