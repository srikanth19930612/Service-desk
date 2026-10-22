// Forward a solution by email (the reference's Forward): To, Cc, Bcc, a subject and message
// prefilled from the "Forward solution" template, and files. Callers check the person may see
// the solution.
import * as z from "zod";
import { db } from "@/lib/db";
import { appUrl, enqueueEmail, renderEmailHtml } from "@/lib/mail/outbox";
import { NOTIFICATION_EVENTS, renderTemplate } from "@/lib/requests/notification-events";
import { getSetting } from "@/lib/settings";
import { MAX_MAIL_ATTACHMENT_BYTES, type StoredFile } from "@/lib/storage";
import { solutionRef } from "./service";

export class ForwardError extends Error {
  constructor(
    message: string,
    public fieldErrors?: Record<string, string[]>,
  ) {
    super(message);
  }
}

const EVENT = "solution.forward";
const addresses = z.array(z.email({ error: "Enter valid email addresses." }));

export const ForwardSchema = z
  .object({
    to: addresses.min(1, { error: "Enter who it goes to." }),
    cc: addresses.default([]),
    bcc: addresses.default([]),
    subject: z.string().trim().min(1, { error: "Enter a subject." }).max(250),
    body: z.string().trim().max(20_000).default(""),
  })
  .refine((f) => f.to.length + f.cc.length + f.bcc.length <= 20, { path: ["to"], error: "At most 20 people in all." });

async function load(id: string) {
  const s = await db.solution.findUnique({ where: { id }, select: { id: true, number: true, title: true, isPublic: true, status: true, isDeleted: true, topic: { select: { name: true } } } });
  if (!s || s.isDeleted) throw new ForwardError("That solution no longer exists.");
  return s;
}

/** Where a reader opens it: the self-service portal for published public solutions, else the console. */
function link(s: { number: number; isPublic: boolean; status: string }) {
  return s.isPublic && s.status === "APPROVED" ? `${appUrl()}/portal/solutions/${s.number}` : `${appUrl()}/solutions/${s.number}`;
}

async function values(s: Awaited<ReturnType<typeof load>>, actorName: string) {
  const ref = solutionRef(s.number, (await getSetting("solutions")).prefix);
  return { "solution.ref": ref, "solution.title": s.title, "topic.name": s.topic?.name ?? "—", "solution.link": link(s), "actor.name": actorName };
}

/** The subject and message the Forward form starts with. */
export async function forwardDraft(id: string, actorName: string) {
  const s = await load(id);
  const def = NOTIFICATION_EVENTS.find((e) => e.event === EVENT)!;
  const row = await db.notificationTemplate.findUnique({ where: { event: EVENT }, select: { subject: true, body: true } });
  const v = await values(s, actorName);
  return { subject: renderTemplate(row?.subject ?? def.subject, v).replace(/\s+/g, " ").trim(), body: renderTemplate(row?.body ?? def.body, v) };
}

/** Sends the forward with its files (already stored) and notes it in the solution's history. */
export async function forwardSolution(id: string, input: z.input<typeof ForwardSchema>, files: StoredFile[], actor: { id: string; name: string }) {
  const r = ForwardSchema.safeParse(input);
  if (!r.success) throw new ForwardError("Check the highlighted fields.", z.flattenError(r.error).fieldErrors as Record<string, string[]>);
  if (files.reduce((n, f) => n + f.size, 0) > MAX_MAIL_ATTACHMENT_BYTES) {
    const mb = Math.round(MAX_MAIL_ATTACHMENT_BYTES / 1024 / 1024);
    throw new ForwardError(`Files may total ${mb} MB at most in one email.`, { files: [`Files may total ${mb} MB at most in one email.`] });
  }
  const s = await load(id);
  const subject = r.data.subject.replace(/\s+/g, " ").trim();
  const body = r.data.body || `${actor.name} forwarded a solution to you: ${link(s)}`;
  await db.$transaction(async (tx) => {
    await enqueueEmail(
      { to: r.data.to, cc: r.data.cc, bcc: r.data.bcc, subject, text: body, html: renderEmailHtml(subject, body.split(/\n{2,}/)), attachments: files, entityType: "Solution", entityId: s.id },
      tx,
    );
    // Bcc stays out of the history, as it stays out of the mail's visible recipients.
    await tx.auditLog.create({
      data: { actorId: actor.id, actorType: "user", action: "solution.forwarded", entityType: "Solution", entityId: s.id, changes: { detail: [...r.data.to, ...r.data.cc].join(", ") } },
    });
  });
}
