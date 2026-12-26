// Phase 449: a request's technician hears that a mail about it did not arrive, and why, so they can
// correct the address or call. Only the technician: never the group, and nobody when it is unassigned
// (the request shows it either way).
import { db } from "@/lib/db";
import { BOUNCE_TEXT, type MailBounce } from "@/lib/mail/bounce";
import { getSetting } from "@/lib/settings";
import { recordHistory } from "./history";
import { NOTIFY_INCLUDE, notifyRequest } from "./notify";

export async function tellUndelivered(requestId: string, failures: Omit<MailBounce, "at">[]) {
  await db.$transaction(async (tx) => {
    const request = await tx.request.findUnique({ where: { id: requestId }, include: NOTIFY_INCLUDE });
    if (!request || request.isDeleted) return;
    const why = failures.map((f) => `${f.address}: ${BOUNCE_TEXT[f.kind]}`);
    await recordHistory(tx, requestId, { id: null, type: "system" }, "email.undelivered", { note: why.join(" ") });
    const tech = request.technician;
    // Their own address being the one that fails, a mail to it would only fail too.
    if (!tech?.isActive || failures.some((f) => f.address === tech.email.toLowerCase())) return;
    await notifyRequest(tx, "request.mail_undelivered.technician", request, [tech.email], await getSetting("requests", tx), {
      "email.address": failures.map((f) => f.address).join(", "),
      "email.reason": why.join("\n"),
      "actor.name": "Service Desk",
    });
  });
}
