// Phase 396: when the site's certificate ends. The proxy renews it by itself about a month before;
// one that comes close to its end was not renewed, and would lock everyone out on the day.
import { connect } from "node:tls";

/** "none": the desk is not served over https here. */
export type CertificateFacts = { state: "none" } | { state: "read"; endsAt: Date } | { state: "failed"; error: string };

const TIMEOUT_MS = 5000;
const KEEP_OK_MS = 60 * 60_000;
const KEEP_FAILED_MS = 5 * 60_000;
const cache = new Map<string, { at: number; facts: CertificateFacts }>();

function endOf(host: string, port: number, servername: string): Promise<Date> {
  return new Promise((resolve, reject) => {
    // Any certificate is read, also an ended or a wrong one: this asks when it ends, and sends nothing.
    const socket = connect({ host, port, servername, rejectUnauthorized: false, timeout: TIMEOUT_MS }, () => {
      const end = Date.parse(socket.getPeerCertificate().valid_to ?? "");
      socket.destroy();
      if (Number.isNaN(end)) reject(new Error("no certificate was shown"));
      else resolve(new Date(end));
    });
    socket.on("timeout", () => socket.destroy(new Error("no answer")));
    socket.on("error", reject);
  });
}

/** Read from the public address, or from the bundled proxy when the server cannot reach its own public address. */
export async function certificateFacts(appUrl: string | undefined, now = new Date(), read = endOf): Promise<CertificateFacts> {
  let url: URL;
  try {
    url = new URL(appUrl ?? "");
  } catch {
    return { state: "none" };
  }
  const name = url.hostname;
  if (url.protocol !== "https:" || name === "localhost" || name.endsWith(".localhost") || name === "127.0.0.1") return { state: "none" };
  const held = cache.get(url.host);
  if (held && now.getTime() - held.at < (held.facts.state === "read" ? KEEP_OK_MS : KEEP_FAILED_MS)) return held.facts;
  let facts: CertificateFacts;
  try {
    facts = { state: "read", endsAt: await read(name, Number(url.port) || 443, name).catch(() => read("caddy", 443, name)) };
  } catch (err) {
    facts = { state: "failed", error: err instanceof Error ? err.message : String(err) };
  }
  cache.set(url.host, { at: now.getTime(), facts });
  return facts;
}
