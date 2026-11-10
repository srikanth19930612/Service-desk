// Problem page actions that email people (the reference's "Notify incident technicians",
// "Notify incident requesters" and "Send notification").
import * as z from "zod";
import { db } from "@/lib/db";
import { appUrl, enqueueEmail } from "@/lib/mail/outbox";
import { getSetting } from "@/lib/settings";
import { recordWork } from "@/lib/work/items";
import { PROBLEM_NOTIFICATION } from "./conversations";
import { ProblemError, type ProblemActor } from "./service";

export const PROBLEM_AUDIENCES = {
  technicians: "Technicians of the linked requests",
  requesters: "Requesters of the linked requests",
  addresses: "These addresses",
} as const;

export const ProblemNotifySchema = z.object({
  audience: z.enum(["technicians", "requesters", "addresses"]),
  to: z.array(z.email({ error: "Enter valid email addresses." })).max(50).default([]),
  subject: z.string().trim().min(1, { error: "Enter a subject." }).max(250),
  message: z.string().trim().min(1, { error: "Enter a message." }).max(20_000),
});

/** Who an audience reaches for this problem (active people, each once). */
export async function problemAudience(problemId: string, audience: keyof typeof PROBLEM_AUDIENCES, to: string[] = []) {
  if (audience === "addresses") return [...new Set(to.map((a) => a.trim().toLowerCase()).filter(Boolean))];
  const requests = await db.request.findMany({
    where: { problemId, isDeleted: false },
    select: { technician: { select: { email: true, isActive: true } }, requester: { select: { email: true, isActive: true } } },
  });
  const people = requests.map((r) => (audience === "technicians" ? r.technician : r.requester)).filter((p): p is { email: string; isActive: boolean } => Boolean(p?.isActive));
  return [...new Set(people.map((p) => p.email.toLowerCase()))];
}

export async function sendProblemNotification(problemId: string, input: z.input<typeof ProblemNotifySchema>, actor: ProblemActor) {
  const r = ProblemNotifySchema.safeParse(input);
  if (!r.success) throw new ProblemError("Check the highlighted fields.", z.flattenError(r.error).fieldErrors as Record<string, string[]>);
  const problem = await db.problem.findUnique({ where: { id: problemId }, select: { number: true, title: true, isDeleted: true } });
  if (!problem || problem.isDeleted) throw new ProblemError("That problem no longer exists.");
  const recipients = await problemAudience(problemId, r.data.audience, r.data.to);
  if (!recipients.length) {
    throw new ProblemError(r.data.audience === "addresses" ? "Enter at least one address." : "No linked request has anyone to tell.", r.data.audience === "addresses" ? { to: ["Enter at least one address."] } : undefined);
  }
  const ref = `${(await getSetting("itsm")).problemPrefix}${problem.number}`;
  await db.$transaction(async (tx) => {
    if (r.data.audience === "requesters") {
      // One email each, so requesters never see one another's addresses; they cannot open
      // the problem in the console, so their email carries no link to it.
      for (const to of recipients) await enqueueEmail({ to: [to], subject: r.data.subject, text: r.data.message, entityType: PROBLEM_NOTIFICATION, entityId: problemId }, tx);
    } else {
      await enqueueEmail(
        { to: recipients, subject: r.data.subject, text: `${r.data.message}\n\n${ref} ${problem.title}\n${appUrl()}/problems/${problem.number}`, entityType: PROBLEM_NOTIFICATION, entityId: problemId },
        tx,
      );
    }
    await recordWork(tx, { kind: "problem", id: problemId }, actor, "problem.notified", { detail: `${PROBLEM_AUDIENCES[r.data.audience]}: ${recipients.length} ${recipients.length === 1 ? "person" : "people"}` });
  });
  return recipients.length;
}
