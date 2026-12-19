import { randomBytes } from "node:crypto";
import type { Prisma } from "@/generated/prisma/client";
import { hashToken } from "@/lib/auth/session-token";
import { db } from "@/lib/db";
import { enqueueEmail, renderEmailHtml } from "@/lib/mail/outbox";

type Tx = Prisma.TransactionClient | typeof db;

/**
 * Creates a one-time password link and queues the email.
 * kind "reset" = forgot password (1 h); "invite" = new account (72 h).
 */
export async function sendPasswordLink(
  user: { id: string; email: string; name: string },
  kind: "reset" | "invite",
  tx: Tx = db,
) {
  const token = randomBytes(32).toString("base64url");
  const ttl = kind === "invite" ? 72 * 3600_000 : 3600_000;
  // SEC-27: the token goes after "#". Browsers never send that part to the server, so it never
  // reaches a request log (Caddy's, the app's or a proxy's) nor a Referer header. The page reads it
  // in the browser and posts it in the form's body.
  const url = `${process.env.APP_URL ?? "http://localhost:3000"}/reset-password#token=${token}`;
  await tx.passwordResetToken.create({
    data: { userId: user.id, tokenHash: hashToken(token), expiresAt: new Date(Date.now() + ttl) },
  });
  const copy =
    kind === "invite"
      ? {
          subject: "Your Service Desk account is ready",
          title: "Welcome to the Service Desk",
          lines: [`Hello ${user.name},`, "An account has been created for you. Choose a password within 72 hours to activate it."],
          label: "Set my password",
        }
      : {
          subject: "Reset your Service Desk password",
          title: "Reset your password",
          lines: [
            `Hello ${user.name},`,
            "Use the button below within one hour to choose a new password.",
            "If you did not ask for this, you can ignore this email.",
          ],
          label: "Choose a new password",
        };
  await enqueueEmail(
    {
      to: [user.email],
      subject: copy.subject,
      text: `${copy.lines.join("\n\n")}\n\n${url}`,
      html: renderEmailHtml(copy.title, copy.lines, { label: copy.label, url }),
      entityType: "User",
      entityId: user.id,
    },
    tx,
  );
}
