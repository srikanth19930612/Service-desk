import nodemailer, { type Transporter } from "nodemailer";
import { db } from "@/lib/db";
import { storedFilePath, storedFiles } from "@/lib/storage";
import { logSystem } from "@/lib/system-log";
import { logoUrl, withInstanceName } from "@/lib/instance";
import { getSetting } from "@/lib/settings";
import { createHash } from "node:crypto";
import { outgoingConfig, smtpOptions, type OutgoingConfig } from "./config";
import { filesLeftOut, withFilesNote, withoutPictures } from "@/lib/rich-text/mail-html";
import { GRAPH_PLAIN_FILE_BYTES, graphTransport, LargeMailError, PermanentMailError } from "./graph";
import { mailColours } from "./mail-colours";
import { appUrl, senderHeaders } from "./outbox";
import { withMailLook } from "./staff-layout";
import { sendRefusals, type MailBounce } from "./bounce";
import { noteUndelivered } from "./undelivered";
import { isCustomerMail } from "@/lib/requests/customer-mail";

const MAX_ATTEMPTS = 5;

/** The files one plain mail still carries: the pictures its words show first, then the smallest. */
function filesThatFit<F extends { size: number; cid?: string }>(files: F[]): F[] {
  let room = GRAPH_PLAIN_FILE_BYTES;
  const fit = new Set<F>();
  for (const f of [...files].sort((a, b) => Number(!!b.cid) - Number(!!a.cid) || a.size - b.size)) {
    if (f.size > room) continue;
    room -= f.size;
    fit.add(f);
  }
  return files.filter((f) => fit.has(f));
}

export const NO_SERVER = "No outgoing mail server is set up: mail waits in the queue until one is set in Setup > Mail server settings or SMTP_HOST.";

/** Whether mail with no server must wait rather than be logged as sent: in production. */
export const logOnlyRefused = (env: Record<string, string | undefined> = process.env) => env.NODE_ENV === "production";
let cached: { key: string; transport: Transporter } | null = null;

/** A transport for these settings (SMTP, or Microsoft 365 through Graph), kept while they stay the same, so a save in Setup takes effect at once. */
export function transportFor(c: OutgoingConfig): Transporter {
  // Where the settings come from counts too: it decides whether the address is checked (SEC-36).
  const key = createHash("sha256")
    .update(c.kind === "graph" ? JSON.stringify(["graph", c.graph]) : JSON.stringify(["smtp", c.source, smtpOptions(c)]))
    .digest("hex");
  if (cached?.key !== key) {
    cached?.transport.close();
    cached = { key, transport: c.kind === "graph" ? graphTransport(c.graph) : nodemailer.createTransport(smtpOptions(c)) };
  }
  return cached.transport;
}

/** The SMTP transport in use, or null when no outgoing server is set. Throws when a saved password cannot be opened. */
export async function getTransport(): Promise<Transporter | null> {
  const c = await outgoingConfig();
  return c ? transportFor(c) : null;
}

/**
 * Sends queued outbound emails. Without an outgoing server, development logs them and marks them
 * sent, so it works offline; production leaves them queued. Failed sends back off exponentially. A transport passed
 * in is used as it is (null: log only); otherwise the server in use is looked up first, and
 * when its settings cannot be read nothing is claimed, so no mail loses a try.
 */
export async function deliverQueuedEmails(batchSize = 25, given?: Pick<Transporter, "sendMail"> | null): Promise<{ processed: number; sent: number; skipped?: string }> {
  let transport = given ?? null;
  // Servers saved in Setup send from their own address.
  let from: string | null = null;
  if (given === undefined) {
    let c: OutgoingConfig | null;
    try {
      c = await outgoingConfig();
    } catch (err) {
      return { processed: 0, sent: 0, skipped: `Outgoing server settings cannot be used: ${err instanceof Error ? err.message : String(err)}` };
    }
    // Phase 165: in production, mail is never marked sent when it only went to the log. It waits
    // in the queue, and goes out once an outgoing server is set (Setup shows the warning).
    if (!c && logOnlyRefused()) return { processed: 0, sent: 0, skipped: NO_SERVER };
    transport = c ? transportFor(c) : null;
    if (c?.source === "setup") from = c.from;
  }
  const due = await db.emailMessage.findMany({
    where: { direction: "OUTBOUND", status: "QUEUED", sendAfter: { lte: new Date() } },
    orderBy: { createdAt: "asc" },
    take: batchSize,
  });
  let sent = 0;
  const instance = due.length ? await getSetting("instance") : null;
  const name = instance?.name ?? "";
  // Phase 511: the organisation's colour and logo for the staff mails. Outlook shows no WebP.
  const look = {
    main: due.length ? mailColours(await getSetting("mailLook"), (await getSetting("appearance")).accent).main : "",
    logo: instance?.logo && instance.logo.mimeType !== "image/webp" ? `${appUrl()}${logoUrl(instance.logo)}` : null,
  };
  // Setup > Mail server settings: the name replies go out with, and where they are answered.
  const mail = due.length ? await getSetting("mail") : null;

  for (const msg of due) {
    // Claim the row so parallel workers never send it twice.
    const claimed = await db.emailMessage.updateMany({
      where: { id: msg.id, status: "QUEUED" },
      data: { status: "SENDING", attempts: { increment: 1 } },
    });
    if (claimed.count === 0) continue;
    let refused: Omit<MailBounce, "at">[] = [];

    try {
      // Files are streamed from storage; one gone since the mail was queued is left out and noted.
      const files = storedFiles(msg.attachments);
      const places = await Promise.all(files.map((f) => storedFilePath(f.storageKey).catch(() => null)));
      const present = files.flatMap((f, i) => (places[i] ? [{ ...f, path: places[i] }] : []));
      const missing = files.filter((_, i) => !places[i]).map((f) => f.fileName);
      let note = missing.length ? `Sent without missing files: ${missing.join(", ")}` : null;
      if (transport) {
        const via = transport;
        // `carried` go with the mail; the others are named in its words (Phase 453).
        const send = (carried: typeof present) => {
          const left = present.filter((f) => !carried.includes(f));
          const names = left.map((f) => f.fileName);
          // Phase 448: with the request's one subject, a staff mail's text says first what it is about (a customer's has its heading).
          const text = msg.textBody && msg.sentSubject && !(msg.notificationEvent && isCustomerMail(msg.notificationEvent)) ? `${msg.subject}\n\n${msg.textBody}` : msg.textBody;
          const html = msg.htmlBody ? withFilesNote(withoutPictures(msg.htmlBody, left.flatMap((f) => (f.cid ? [f.cid] : []))), names) : null;
          return via.sendMail({
            ...(mail ? senderHeaders(from ?? msg.fromAddress, mail) : { from: from ?? msg.fromAddress }),
            to: msg.toAddresses,
            cc: msg.ccAddresses.length ? msg.ccAddresses : undefined,
            bcc: msg.bccAddresses.length ? msg.bccAddresses : undefined,
            attachments: carried.length ? carried.map((f) => ({ filename: f.fileName, path: f.path, contentType: f.mimeType, ...(f.cid ? { cid: f.cid } : {}) })) : undefined,
            subject: msg.sentSubject ?? msg.subject,
            text: names.length ? `${text ?? ""}\n\n${filesLeftOut(names)}` : (text ?? undefined),
            html: html ? withMailLook(withInstanceName(html, name), look) : undefined,
            messageId: msg.messageId ?? undefined,
            inReplyTo: msg.inReplyTo ?? undefined,
            references: msg.references ?? undefined,
            // Automatic answers and notices say so, and ask auto-responders not to answer them.
            ...((msg.headers as Record<string, unknown> | null)?.["auto-submitted"] ? { headers: { "Auto-Submitted": (msg.headers as Record<string, unknown>)["auto-submitted"] === "auto-generated" ? "auto-generated" : "auto-replied", "X-Auto-Response-Suppress": "All" } } : {}),
          });
        };
        let info: Awaited<ReturnType<typeof send>>;
        try {
          info = await send(present);
        } catch (err) {
          // Phase 453: Microsoft 365 did not take the files, and the mail surely did not go out. The
          // words matter more: they go now when another try would end the same, else at the last try.
          if (!(err instanceof LargeMailError) || !(err.permanent || msg.attempts + 1 >= MAX_ATTEMPTS)) throw err;
          let carried = filesThatFit(present);
          info = await send(carried).catch((e: unknown) => {
            // Long words leave the small files no room either; this one surely did not go out either.
            if (!(e instanceof LargeMailError || e instanceof PermanentMailError) || !carried.length) throw e;
            carried = [];
            return send(carried);
          });
          const names = present.filter((f) => !carried.includes(f)).map((f) => f.fileName).join(", ");
          note = [note, `Sent without files Microsoft 365 did not take: ${names} (${err.message})`].filter(Boolean).join(". ").slice(0, 1000);
          await logSystem({
            message: `Mail "${msg.subject.slice(0, 120)}" to ${msg.toAddresses.join(", ").slice(0, 200)} went out without its large files, which it names: ${names.slice(0, 150)}.`,
            module: "Mail",
            subModule: "Outgoing",
            action: "Send",
            type: "ERROR",
            probableCause: err.message,
          });
        }
        await db.emailMessage.update({
          where: { id: msg.id },
          data: { status: "SENT", sentAt: new Date(), messageId: msg.messageId ?? info.messageId ?? null, lastError: note },
        });
        // Phase 449: taken for some people, refused for others.
        refused = sendRefusals(info);
      } else {
        console.log(`[mail:dev] to=${msg.toAddresses.join(",")} subject="${msg.subject}"${present.length ? ` files=${present.length}` : ""}`);
        await db.emailMessage.update({ where: { id: msg.id }, data: { status: "SENT", sentAt: new Date(), lastError: note } });
      }
      sent++;
    } catch (err) {
      const attempts = msg.attempts + 1;
      // A mail Microsoft 365 refuses as too large fails at once: another try would not mend it.
      // Phase 449: nor would it when the server knows none of the addresses.
      refused = sendRefusals(err);
      const nobody = refused.length > 0 && refused.every((r) => r.kind === "ADDRESS") && refused.length >= new Set([...msg.toAddresses, ...msg.ccAddresses, ...msg.bccAddresses].map((a) => a.toLowerCase())).size;
      const failed = attempts >= MAX_ATTEMPTS || nobody || (err as { permanent?: boolean } | null)?.permanent === true;
      const error = String(err instanceof Error ? err.message : err).slice(0, 1000);
      await db.emailMessage.update({
        where: { id: msg.id },
        data: {
          status: failed ? "FAILED" : "QUEUED",
          lastError: error,
          sendAfter: new Date(Date.now() + 2 ** attempts * 60_000),
        },
      });
      // Given up after every retry: the System log says so.
      if (failed) {
        await logSystem({
          message: `Mail "${msg.subject.slice(0, 120)}" to ${msg.toAddresses.join(", ").slice(0, 200)} could not be sent after ${attempts} attempts.`,
          module: "Mail",
          subModule: "Outgoing",
          action: "Send",
          type: "ERROR",
          probableCause: error,
        });
        // Its request says so too, with the server's own words.
        if (!refused.length) {
          const kind = /too large/i.test(error) ? "SIZE" : "OTHER";
          refused = msg.toAddresses.map((a) => ({ address: a.toLowerCase(), kind, code: null, detail: error.slice(0, 500) }));
        }
      } else refused = [];
    }
    if (refused.length) await noteUndelivered(msg.id, refused).catch((err) => console.error(`[mail] could not note the refusals of ${msg.id}`, err));
  }
  return { processed: due.length, sent };
}
