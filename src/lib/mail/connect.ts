// SEC-36: how the desk connects to a mail server set in Setup. The name is looked up once, at the
// moment of connecting; every address it gives is checked, and the connection goes to exactly those.
// Checking only when the settings are saved or tested is not enough: whoever runs the name's DNS can
// point it at this server, or at a cloud's metadata service, a minute later.
import net from "node:net";
import { mailLookup, mailLiteralError } from "@/lib/net/address-guard";

/** Whether this server's address is checked: one set in Setup, in production. The server's owner answers for SMTP_* and IMAP_*. */
export const mailGuarded = (c: { source?: "setup" | "env" }, env: Record<string, string | undefined> = process.env) => env.NODE_ENV === "production" && c.source !== "env";

/** For a connection to several addresses: long enough for a slow server, short enough to reach the next within the time given. */
const ATTEMPT_MS = 3_000;

/**
 * A socket for nodemailer (`getSocket`), connected to a checked address. Encryption is still
 * nodemailer's, with the certificate checked against the server's name, not the address.
 */
export function guardedSocket(target: { host: string; port: number; timeoutMs: number }) {
  return (_options: unknown, callback: (err: Error | null, found?: { connection: net.Socket }) => void) => {
    const refused = mailLiteralError(target.host);
    if (refused) return void setImmediate(() => callback(new Error(refused)));
    const socket = net.connect({ host: target.host, port: target.port, lookup: mailLookup(), autoSelectFamilyAttemptTimeout: ATTEMPT_MS });
    let settled = false;
    const settle = (err: Error | null) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      if (err) {
        socket.destroy();
        callback(err);
      } else callback(null, { connection: socket });
    };
    const timer = setTimeout(() => settle(new Error("Connection timeout")), target.timeoutMs);
    // Stays on after the socket is handed over: an error in between must not end the worker.
    socket.on("error", settle);
    socket.once("connect", () => settle(null));
  };
}
