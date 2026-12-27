// What the reference's Contract tab of Setup > Notification rules mails, besides the expiry
// reminder in ./service: a contract canceled, a note added, and Email the Owner / Email the
// Vendor written from the contract page from their templates. Everything mailed about a
// contract, and its notes, show in its Conversations tab.
//
// Callers check that the person may edit the contract. The compose mails go only to the
// contract's owner or its vendor's address: the form never chooses the recipient.
import * as z from "zod";
import { db } from "@/lib/db";
import { dayText } from "@/lib/history-values";
import { appUrl, enqueueEmail, renderEmailHtml } from "@/lib/mail/outbox";
import { NOTIFICATION_EVENTS, renderTemplate } from "@/lib/requests/notification-events";
import { ContractError, contractRef, notifyContract, type Actor } from "./service";

const day = (d: Date | null) => (d ? dayText(d) : "no end date");
const link = (id: string) => ({ label: "Open the contract", url: `${appUrl()}/contracts/${id}` });

async function load(id: string) {
  const c = await db.contract.findUnique({
    where: { id },
    include: { vendor: { select: { name: true, email: true, contactName: true } }, owner: { select: { id: true, name: true, email: true, isActive: true } } },
  });
  if (!c || c.isDeleted) throw new ContractError("That contract no longer exists.");
  return c;
}
type Loaded = Awaited<ReturnType<typeof load>>;

const values = async (c: Loaded, actor: { name: string } | null) => ({
  "contract.ref": await contractRef(c.number),
  "contract.name": c.name,
  "contract.vendor": c.vendor ? ` (${c.vendor.name})` : "",
  "contract.endDate": day(c.endDate),
  "owner.name": c.owner?.name ?? "",
  "vendor.contact": c.vendor?.contactName ?? c.vendor?.name ?? "",
  "actor.name": actor?.name ?? "The system",
});

export const CancelSchema = z.object({ reason: z.string().trim().min(1, { error: "Say why it is canceled." }).max(2000) });

/** Cancel Contract: no reminders, requests or renewals after. The owner and the people to notify hear. */
export async function cancelContract(id: string, reason: string, actor: Actor) {
  const r = CancelSchema.safeParse({ reason });
  if (!r.success) throw new ContractError("Say why it is canceled.", { reason: ["Say why it is canceled."] });
  const c = await load(id);
  if (c.canceledAt) throw new ContractError("This contract is already canceled.");
  if (c.isDraft) throw new ContractError("A draft contract cannot be canceled. Delete it instead.");
  const v = { ...(await values(c, actor)), "contract.reason": r.data.reason };
  await db.$transaction(async (tx) => {
    const claim = await tx.contract.updateMany({ where: { id, canceledAt: null, isDeleted: false }, data: { canceledAt: new Date(), cancelReason: r.data.reason } });
    if (claim.count !== 1) throw new ContractError("This contract is already canceled.");
    await tx.auditLog.create({ data: { actorId: actor.id, actorType: actor.type, action: "contract.canceled", entityType: "Contract", entityId: id, changes: { detail: r.data.reason } } });
    await notifyContract(tx, "contract.canceled", v, c, { entityId: id, link: link(id) }, { except: actor.id });
  });
}

export const NoteSchema = z.object({ body: z.string().trim().min(1, { error: "Write the note first." }).max(10_000) });

/** Add Note: kept on the contract; the owner and the technicians to notify hear (not outside addresses). */
export async function addContractNote(id: string, body: string, actor: Actor & { id: string }) {
  const r = NoteSchema.safeParse({ body });
  if (!r.success) throw new ContractError("Write the note first.", { body: ["Write the note first."] });
  const c = await load(id);
  const v = { ...(await values(c, actor)), "note.body": r.data.body };
  await db.$transaction(async (tx) => {
    await tx.contractNote.create({ data: { contractId: id, authorId: actor.id, body: r.data.body } });
    await tx.auditLog.create({ data: { actorId: actor.id, actorType: "user", action: "contract.note_added", entityType: "Contract", entityId: id } });
    await notifyContract(tx, "contract.note.added", v, c, { entityId: id, link: link(id) }, { internal: true, except: actor.id });
  });
}

export type ComposeKind = "owner" | "vendor";
const COMPOSE_EVENT = { owner: "contract.owner.compose", vendor: "contract.vendor.compose" } as const;

/** Who an Email the Owner / Vendor goes to: fixed by the contract, or null when there is no one. */
export function composeRecipient(c: Loaded, kind: ComposeKind) {
  if (kind === "owner") return c.owner?.isActive ? { name: c.owner.name, email: c.owner.email } : null;
  return c.vendor?.email ? { name: c.vendor.contactName ?? c.vendor.name, email: c.vendor.email } : null;
}

/** The form's starting subject and text: the admin's saved template, else the default. */
export async function composeDraft(id: string, kind: ComposeKind) {
  const c = await load(id);
  const to = composeRecipient(c, kind);
  const def = NOTIFICATION_EVENTS.find((e) => e.event === COMPOSE_EVENT[kind])!;
  const row = await db.notificationTemplate.findUnique({ where: { event: def.event }, select: { subject: true, body: true } });
  const v = await values(c, null);
  return { to, subject: renderTemplate(row?.subject ?? def.subject, v).replace(/\s+/g, " ").trim(), body: renderTemplate(row?.body ?? def.body, v) };
}

export const ComposeSchema = z.object({
  subject: z.string().trim().min(1, { error: "Enter a subject." }).max(250),
  body: z.string().trim().min(1, { error: "Write the message." }).max(20_000),
});

/** Sends the Email the Owner / Vendor message to the contract's own owner or vendor. */
export async function sendContractEmail(id: string, kind: ComposeKind, input: z.input<typeof ComposeSchema>, actor: Actor & { id: string }) {
  const r = ComposeSchema.safeParse(input);
  if (!r.success) throw new ContractError("Check the highlighted fields.", z.flattenError(r.error).fieldErrors as Record<string, string[]>);
  const c = await load(id);
  const to = composeRecipient(c, kind);
  if (!to) throw new ContractError(kind === "owner" ? "The contract has no active owner to email." : "The vendor has no email address.");
  const subject = r.data.subject.replace(/\s+/g, " ").trim();
  await db.$transaction(async (tx) => {
    await enqueueEmail(
      { to: [to.email], subject, text: r.data.body, html: renderEmailHtml(subject, r.data.body.split(/\n{2,}/)), entityType: "Contract", entityId: id },
      tx,
    );
    await tx.auditLog.create({ data: { actorId: actor.id, actorType: "user", action: kind === "owner" ? "contract.emailed_owner" : "contract.emailed_vendor", entityType: "Contract", entityId: id, changes: { detail: to.email } } });
  });
}

/** The Conversations tab: mails sent about the contract and its notes, newest first. */
export async function contractConversations(id: string) {
  const [mails, notes] = await Promise.all([
    db.emailMessage.findMany({ where: { entityType: "Contract", entityId: id }, orderBy: { createdAt: "desc" }, take: 200, select: { id: true, subject: true, textBody: true, toAddresses: true, createdAt: true } }),
    db.contractNote.findMany({ where: { contractId: id }, orderBy: { createdAt: "desc" }, take: 200, include: { author: { select: { name: true } } } }),
  ]);
  return [
    ...mails.map((m) => ({ kind: "email" as const, id: m.id, at: m.createdAt, title: m.subject, body: m.textBody ?? "", who: m.toAddresses.join(", ") })),
    ...notes.map((n) => ({ kind: "note" as const, id: n.id, at: n.createdAt, title: "Note", body: n.body, who: n.author?.name ?? "—" })),
  ].sort((a, b) => b.at.getTime() - a.at.getTime());
}
