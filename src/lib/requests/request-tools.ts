// Request detail actions: duplicate, convert between incident and service request, forward.
import * as z from "zod";
import { db } from "@/lib/db";
import { activeSettable } from "@/lib/automation/active-values";
import { renderEmailHtml } from "@/lib/mail/outbox";
import { enqueueEmailFor } from "@/lib/mail/personal";
import { getSetting } from "@/lib/settings";
import { formatDateTimeFor } from "@/lib/time";
import { parseValues } from "./custom-fields";
import { recordHistory } from "./history";
import { linkChildren } from "./links";
import { formatRef } from "./ref";
import { addComment, createRequest, RequestError, updateRequest, type Actor } from "./service";

/**
 * A new request with the same details: through createRequest, so numbering, rules, SLA and
 * notifications apply as for any new request. Conversation, approvals, tasks, history, SLA
 * timers and files are not copied (files would share storage with the original).
 */
export async function duplicateRequest(id: string, actor: Actor) {
  const r = await db.request.findUnique({ where: { id } });
  if (!r || r.isDeleted) throw new RequestError("That request no longer exists.");
  const settings = await getSetting("requests");
  // Phase 299: the copy starts only with values still switched on (a group, priority or category
  // switched off since is left out, for the copy's rules and defaults to fill in).
  const kept = (
    await activeSettable(db, {
      groupId: r.groupId,
      siteId: r.siteId,
      priorityId: r.priorityId,
      impactId: r.impactId,
      urgencyId: r.urgencyId,
      levelId: r.levelId,
      requestTypeId: r.requestTypeId,
      categoryId: r.categoryId,
      subCategoryId: r.subCategoryId,
      itemId: r.itemId,
    })
  ).set;
  const copy = await createRequest(
    {
      kind: r.kind,
      templateId: r.templateId,
      subject: r.subject,
      description: r.description,
      requesterId: r.requesterId,
      groupId: kept.groupId ?? null,
      siteId: kept.siteId ?? null,
      priorityId: kept.priorityId ?? null,
      impactId: kept.impactId ?? null,
      impactDetails: r.impactDetails,
      urgencyId: kept.urgencyId ?? null,
      levelId: kept.levelId ?? null,
      modeId: r.modeId,
      requestTypeId: kept.requestTypeId ?? null,
      categoryId: kept.categoryId ?? null,
      subCategoryId: kept.subCategoryId ?? null,
      itemId: kept.itemId ?? null,
      emailsToNotify: r.emailsToNotify,
      customFields: parseValues(r.customFields) as Record<string, unknown>,
    },
    actor,
    // Values come from an existing request: no form rules or required-field checks to re-run.
    { source: "console", audience: "system" },
  );
  await db.$transaction(async (tx) => {
    // The copy becomes a child of the original (of its parent, when the original is a child);
    // when that parent is in the trash the copy stays unlinked.
    await linkChildren(r.id, [copy.id], "Duplicated from this request", actor, { tx }).catch((err) => {
      if (!(err instanceof RequestError)) throw err;
    });
    await recordHistory(tx, r.id, actor, "request.duplicated", { to: formatRef(copy, settings) });
    await recordHistory(tx, copy.id, actor, "request.duplicated_from", { from: formatRef(r, settings) });
  });
  return copy;
}

/**
 * Turns an incident into a service request or back. The reference changes (INC-n becomes
 * SR-n) and the SLA is matched again; a template for the other kind is unlinked.
 */
export async function convertRequestKind(id: string, actor: Actor) {
  const r = await db.request.findUnique({ where: { id }, include: { template: { select: { kind: true } }, status: true } });
  if (!r || r.isDeleted) throw new RequestError("That request no longer exists.");
  if (r.status.statusType === "COMPLETED") throw new RequestError("Reopen the request before converting it.");
  const settings = await getSetting("requests");
  const kind = r.kind === "INCIDENT" ? "SERVICE_REQUEST" : "INCIDENT";
  const before = formatRef(r, settings);
  const after = formatRef({ kind, number: r.number }, settings);
  return db.$transaction(async (tx) => {
    if (r.template && r.template.kind !== kind) await tx.request.update({ where: { id }, data: { templateId: null } });
    const updated = await updateRequest(id, { kind }, actor, { tx, reason: `Converted from ${before} to ${after}` });
    await recordHistory(tx, id, actor, "request.converted", { from: before, to: after, templateCleared: Boolean(r.template && r.template.kind !== kind) });
    return updated;
  });
}

export const ForwardSchema = z.object({
  to: z
    .array(z.email({ error: "Enter valid email addresses." }))
    .min(1, { error: "Enter at least one address." })
    .max(10, { error: "Up to 10 addresses." }),
  note: z.string().trim().max(5000).optional(),
});

/**
 * Sends the request's summary and its public conversation to other addresses. Internal notes
 * and attachments are never included. The forward is recorded as an internal note.
 */
export async function forwardRequest(id: string, input: z.input<typeof ForwardSchema>, actor: Actor) {
  const parsed = ForwardSchema.safeParse(input);
  if (!parsed.success) throw new RequestError("Check the addresses.", { to: [parsed.error.issues[0]?.message ?? "Check the addresses."] });
  const { to, note } = parsed.data;
  const r = await db.request.findUnique({
    where: { id },
    include: {
      requester: { select: { name: true } },
      status: { select: { name: true } },
      site: { select: { timeZone: true } },
      comments: { where: { OR: [{ kind: { in: ["REPLY", "REQUESTER_MESSAGE"] } }, { kind: "NOTE", isPublic: true }] }, orderBy: { createdAt: "asc" }, include: { author: { select: { name: true } } } },
    },
  });
  if (!r || r.isDeleted) throw new RequestError("That request no longer exists.");
  const settings = await getSetting("requests");
  const ref = formatRef(r, settings);
  // Times in each reader's own format and zone (the site's zone without one): one mail per group of readers.
  await enqueueEmailFor({ to, entityType: "Request", entityId: r.id, ownThread: true }, (person) => {
    const tz = person?.timeZone ?? r.site?.timeZone ?? undefined;
    const lines = [
      ...(note ? [`${actor.name} wrote: ${note}`] : [`${actor.name} forwarded this request to you.`]),
      `${ref}: ${r.subject}`,
      `Requester: ${r.requester.name}. Status: ${r.status.name}. Raised ${formatDateTimeFor(person, r.createdAt, tz)}.`,
      ...(r.description ? [`Description:\n${r.description}`] : []),
      ...r.comments.map((c) => `${c.author?.name ?? c.authorEmail ?? "Unknown"}, ${formatDateTimeFor(person, c.createdAt, tz)}:\n${c.body}`),
    ];
    return { subject: `Fwd: [${ref}] ${r.subject}`, text: lines.join("\n\n"), html: renderEmailHtml(`Fwd: ${ref} ${r.subject}`, lines) };
  });
  await addComment(id, { kind: "NOTE", isPublic: false, body: `Forwarded to ${to.join(", ")}${note ? `: ${note}` : "."}` }, actor);
}
