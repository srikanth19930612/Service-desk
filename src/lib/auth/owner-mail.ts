// A short mail to the owner of an account about a change to how they sign in (two-factor,
// Microsoft link): sent to the account's own address, so a change made by someone else is seen.
import { db } from "@/lib/db";
import { enqueueEmail, renderEmailHtml } from "@/lib/mail/outbox";

export async function mailOwner(userId: string, subject: string, paragraphs: string[]) {
  const user = await db.user.findUnique({ where: { id: userId }, select: { email: true, name: true } });
  if (!user) return;
  const lines = [`Hello ${user.name},`, ...paragraphs];
  await enqueueEmail({ to: [user.email], subject, text: lines.join("\n\n"), html: renderEmailHtml(subject, lines), entityType: "User", entityId: userId });
}
