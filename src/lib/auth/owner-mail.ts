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

export const PASSWORD_CHANGED_SUBJECT = "Your Service Desk password was changed";

/**
 * SEC-29: every new password is mailed to the account's owner, however it was set ("changed in
 * My account", "reset with an emailed link", "set by an administrator on the server").
 */
export async function mailPasswordChanged(userId: string, how: string) {
  await mailOwner(userId, PASSWORD_CHANGED_SUBJECT, [
    `The password of your Service Desk account was ${how}, and other sessions were signed out.`,
    "If this was not you, use \"Forgot password\" on the sign-in page to choose a new one, and tell your administrator at once.",
  ]);
}
