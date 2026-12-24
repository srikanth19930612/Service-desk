// Phase 432: every file that comes into the desk from outside is shown to a malware scanner
// (ClamAV, see ./clamav) before it is stored: attachments in the console, the portal and chat,
// files of incoming mail, pasted pictures, the logo and profile pictures. Off until Setup >
// Malware scan switches it on. A file the scanner names is refused, written to the audit trail and
// the System log, and told to the people who watch System status. Server only.
import { z } from "zod";
import { audit } from "@/lib/audit";
import { db } from "@/lib/db";
import { getSetting, saveSetting, type SettingValue } from "@/lib/settings";
import { logSystem } from "@/lib/system-log";
import { beyondLimits, scanBytes, ScannerError, scannerVersion, testFile, type ScannerVersion } from "./clamav";

export type ScanConfig = SettingValue<"malwareScan">;
export type ScanItem = { name: string; data: Uint8Array };

export const SCAN_PATH = "/admin/malware-scan";
/** One file may take this long from the first byte sent to the verdict; a scan that takes longer counts as the scanner not answering. */
const SCAN_TIMEOUT_MS = 60_000;

export const scanConfig = () => getSetting("malwareScan");
const addressOf = (c: Pick<ScanConfig, "host" | "port">) => ({ host: c.host, port: c.port });

/** The name as it may be written to a log or shown: no folders, plain characters, not long. */
const shownName = (name: string) => name.replace(/[^\w.\- ()]+/g, "_").slice(0, 150) || "file";

/** What the person who sent the file is told. A file over the scanner's limits was not looked through: that is said, not "a threat". */
export const foundText = (name: string, signature = "") =>
  beyondLimits(signature)
    ? `${shownName(name)}: this file is too large or too deeply packed for the malware scanner to look through, so nothing was stored.`
    : `${shownName(name)}: the malware scanner found a threat in this file, so nothing was stored.`;
export const DOWN_TEXT = "The files could not be checked for malware just now, so nothing was stored. Try again in a few minutes.";

export type ScanOutcome =
  /** Scanning is switched off. */
  | { state: "off" }
  | { state: "clean" }
  /** The scanner did not answer and Setup says to store files then: stored without a scan. */
  | { state: "unchecked"; error: string }
  | { state: "found"; name: string; signature: string }
  /** The scanner did not answer and Setup says to refuse files then. */
  | { state: "down"; error: string };

/** Where a file came from, for the entries written when one is refused. */
export type ScanSource = { by?: { id: string; name: string } | null; from?: string };

/** The person signed in, when this runs in a request; the worker (incoming mail) has none. */
async function uploader(): Promise<{ id: string; name: string } | null> {
  try {
    const { getCurrentUser } = await import("@/lib/auth/session");
    const user = await getCurrentUser();
    return user ? { id: user.id, name: user.name } : null;
  } catch {
    return null;
  }
}

/** The people who can open Setup > System status and sign in: they hear about a file that was refused. */
const watchers = () =>
  db.user.findMany({
    where: { isActive: true, loginEnabled: true, roles: { some: { role: { permissions: { some: { module: "admin.data", action: "manage" } } } } } },
    select: { id: true },
  });

async function reportFound(item: ScanItem, signature: string, source: ScanSource) {
  const who = source.by === undefined ? await uploader() : source.by;
  const name = shownName(item.name);
  const from = source.from ?? (who ? who.name : "someone who is not signed in");
  // Over the scanner's limits: refused, and said as what it is. Nobody's computer needs a look for that.
  const over = beyondLimits(signature);
  await audit({ actorId: who?.id ?? null, action: over ? "malware.not_scanned" : "malware.found", entityType: "Upload", changes: { fileName: name, signature, bytes: item.data.length, from } });
  await logSystem({
    message: over ? `"${name}" from ${from} is too large or too deeply packed for the malware scanner to look through (${signature}). The file was not stored.` : `Malware found in "${name}" from ${from}: ${signature}. The file was not stored.`,
    module: "Admin",
    subModule: "Malware scan",
    action: over ? "Not scanned" : "Found",
    type: "ERROR",
    actorId: who?.id ?? null,
  });
  if (over) return;
  const people = await watchers();
  if (people.length) {
    await db.notification.createMany({
      data: people.map((p) => ({
        userId: p.id,
        title: "Malware found in a file sent to the desk",
        body: `"${name}" from ${from}: ${signature}. The file was not stored. If it came from a colleague, their computer may need a look.`,
        link: "/admin/system-log",
        entityType: "MalwareScan",
      })),
    });
  }
}

/** One System log line per ten minutes while the scanner does not answer: a mailbox polled every minute would fill the log. */
async function reportDown(error: string, stored: boolean) {
  const action = "Scanner down";
  const recent = await db.systemLog.findFirst({ where: { module: "Admin", subModule: "Malware scan", action, createdAt: { gte: new Date(Date.now() - 10 * 60_000) } }, select: { id: true } });
  if (recent) return;
  await logSystem({
    message: stored ? "The malware scanner does not answer: files are stored without a scan, as Setup > Malware scan says." : "The malware scanner does not answer: files are refused until it does.",
    module: "Admin",
    subModule: "Malware scan",
    action,
    type: "ERROR",
    probableCause: error,
  });
}

const failureText = (err: unknown) => (err instanceof ScannerError ? err.message : `The scan failed: ${err instanceof Error ? err.message : String(err)}`);

/**
 * Shows these files to the scanner, one after another, and stops at the first it names. Nothing is
 * stored here; the caller stores only after "off", "clean" or "unchecked". Never throws.
 */
export async function scanItems(items: ScanItem[], config?: ScanConfig, source: ScanSource = {}): Promise<ScanOutcome> {
  const c = config ?? (await scanConfig());
  if (!c.enabled) return { state: "off" };
  let unchecked: string | null = null;
  for (const item of items) {
    if (item.data.length === 0) continue;
    try {
      const verdict = await scanBytes(item.data, addressOf(c), SCAN_TIMEOUT_MS);
      if (!verdict.clean) {
        // Telling about it must never turn a refusal into a stored file.
        await reportFound(item, verdict.signature, source).catch((err) => console.error("[malware-scan] could not record a found file", err));
        return { state: "found", name: item.name, signature: verdict.signature };
      }
    } catch (err) {
      const error = failureText(err);
      await reportDown(error, c.whenDown === "accept").catch(() => {});
      if (c.whenDown === "refuse") return { state: "down", error };
      unchecked = error;
    }
  }
  return unchecked ? { state: "unchecked", error: unchecked } : { state: "clean" };
}

/** The message for the person when the files may not be stored, or null when they may. */
export const refusalOf = (outcome: ScanOutcome): string | null => (outcome.state === "found" ? foundText(outcome.name, outcome.signature) : outcome.state === "down" ? DOWN_TEXT : null);

/** A file the scanner named, or one it could not look at while Setup says to refuse those. The message is for the person. */
export class FileRefusedError extends Error {
  constructor(
    message: string,
    public reason: "found" | "down",
  ) {
    super(message);
  }
}

// Uploaded files that were scanned in this request and may be stored: the form's check and the
// store both ask, and the file goes to the scanner once.
const cleared = new WeakSet<File>();

/** Scans uploaded files that were not scanned yet. Returns the message for the person, or null. */
export async function uploadRefusal(files: File[], source: ScanSource = {}): Promise<string | null> {
  const todo = files.filter((f) => f.size > 0 && !cleared.has(f));
  if (!todo.length) return null;
  const config = await scanConfig();
  if (!config.enabled) return null;
  const items = await Promise.all(todo.map(async (f) => ({ name: f.name, data: new Uint8Array(await f.arrayBuffer()) })));
  const refusal = refusalOf(await scanItems(items, config, source));
  if (!refusal) for (const f of todo) cleared.add(f);
  return refusal;
}

/** The same for bytes that are no uploaded File (a logo, a profile picture). */
export async function bytesRefusal(name: string, data: Uint8Array, source: ScanSource = {}): Promise<string | null> {
  return refusalOf(await scanItems([{ name, data }], undefined, source));
}

/** For the store itself, bytes that are no uploaded File: throws FileRefusedError where bytesRefusal would give a message. */
export async function assertStorableBytes(name: string, data: Uint8Array) {
  const outcome = await scanItems([{ name, data }]);
  const refusal = refusalOf(outcome);
  if (refusal) throw new FileRefusedError(refusal, outcome.state === "found" ? "found" : "down");
}

/** For the store itself: throws FileRefusedError where uploadRefusal would give a message. */
export async function assertStorable(files: File[]) {
  const config = await scanConfig();
  if (!config.enabled) return;
  const todo = files.filter((f) => f.size > 0 && !cleared.has(f));
  if (!todo.length) return;
  const items = await Promise.all(todo.map(async (f) => ({ name: f.name, data: new Uint8Array(await f.arrayBuffer()) })));
  const outcome = await scanItems(items, config);
  const refusal = refusalOf(outcome);
  if (refusal) throw new FileRefusedError(refusal, outcome.state === "found" ? "found" : "down");
}

// Incoming mail ---------------------------------------------------------------------------------

/** A mail whose files cannot be looked at just now. It stays unread in the mailbox; the reading goes on with the next mail. */
export class MailWaitsError extends Error {}

export type MailScan =
  /** The scanner is away and Setup says to refuse files then: the whole mail waits. */
  | { state: "wait"; error: string }
  /** The files to leave out of the mail, by their place in the list, and why. The rest may be stored. */
  | { state: "done"; leftOut: Map<number, "found" | "unscannable"> };

/**
 * The files of one incoming mail. Unlike an upload, nobody is there to try again, and one mail must
 * never hold up the mailbox. So every file gets its verdict before anything is written down: a
 * mail that has to wait is not reported once a minute for the file found in it. And when the scan
 * of a file fails, the scanner is asked whether it is there at all. It is not: the mail waits. It
 * is: the file is tried once more, and a file it still cannot look at is left out, the mail kept.
 */
export async function scanMailFiles(items: ScanItem[], config: ScanConfig | undefined, from: string): Promise<MailScan> {
  const c = config ?? (await scanConfig());
  const leftOut = new Map<number, "found" | "unscannable">();
  if (!c.enabled) return { state: "done", leftOut };
  const at = addressOf(c);
  const look = (item: ScanItem) => scanBytes(item.data, at, SCAN_TIMEOUT_MS).catch((err: unknown) => ({ error: failureText(err) }));
  const found: { item: ScanItem; signature: string }[] = [];
  const unscannable: { item: ScanItem; error: string }[] = [];
  for (const [i, item] of items.entries()) {
    if (item.data.length === 0) continue;
    let verdict = await look(item);
    if ("error" in verdict) {
      if (c.whenDown === "accept") {
        await reportDown(verdict.error, true).catch(() => {});
        continue;
      }
      const there = await scannerVersion(at).then(
        () => true,
        () => false,
      );
      if (!there) {
        await reportDown(verdict.error, false).catch(() => {});
        return { state: "wait", error: verdict.error };
      }
      verdict = await look(item);
      if ("error" in verdict) {
        leftOut.set(i, "unscannable");
        unscannable.push({ item, error: verdict.error });
        continue;
      }
    }
    if (!verdict.clean) {
      leftOut.set(i, "found");
      found.push({ item, signature: verdict.signature });
    }
  }
  for (const f of found) await reportFound(f.item, f.signature, { by: null, from }).catch((err) => console.error("[malware-scan] could not record a found file", err));
  for (const u of unscannable) {
    await logSystem({
      message: `The malware scanner could not look at "${shownName(u.item.name)}" from ${from}, tried twice. The file was left out and the mail was kept.`,
      module: "Admin",
      subModule: "Malware scan",
      action: "Not scanned",
      type: "ERROR",
      probableCause: u.error,
    }).catch(() => {});
  }
  return { state: "done", leftOut };
}

// Setup > Malware scan and System status -----------------------------------------------------
export type ScannerFacts = {
  enabled: boolean;
  whenDown: ScanConfig["whenDown"];
  /** "host:port", for the texts. */
  address: string;
  /** What the scanner said of itself; null when it is off or did not answer. */
  scanner: ScannerVersion | null;
  error: string | null;
};

/** Whether the scanner answers, and how old its signatures are. Asks nothing while scanning is off. */
export async function scannerFacts(config?: ScanConfig): Promise<ScannerFacts> {
  const c = config ?? (await scanConfig());
  const base = { enabled: c.enabled, whenDown: c.whenDown, address: `${c.host}:${c.port}` };
  if (!c.enabled) return { ...base, scanner: null, error: null };
  try {
    return { ...base, scanner: await scannerVersion(addressOf(c)), error: null };
  } catch (err) {
    return { ...base, scanner: null, error: err instanceof Error ? err.message : String(err) };
  }
}

// A host name or an address: no scheme, no path, nothing a shell or a URL would read differently.
const HOST = /^(?=.{1,253}$)([A-Za-z0-9]([A-Za-z0-9-]{0,61}[A-Za-z0-9])?)(\.[A-Za-z0-9]([A-Za-z0-9-]{0,61}[A-Za-z0-9])?)*$|^[0-9A-Fa-f:]{2,45}$/;

const ScanForm = z.object({
  enabled: z.boolean(),
  host: z.string().trim().regex(HOST, "Give the scanner's host name or address, for example clamav."),
  port: z.coerce.number({ message: "Give a port number." }).int("Give a whole number.").min(1, "From 1 to 65535.").max(65535, "From 1 to 65535."),
  whenDown: z.enum(["refuse", "accept"], { message: "Choose one." }),
});

export type ScanSaveResult = { ok: true; config: ScanConfig } | { ok: false; error?: string; fieldErrors?: Record<string, string[]> };

/**
 * Saves Setup > Malware scan. Scanning is switched on only when the scanner answers at the address
 * given: switched on against a scanner that is not there, every upload would be refused.
 */
export async function saveScanSettings(given: { enabled: boolean; host: string; port: string; whenDown: string }, actorId: string): Promise<ScanSaveResult> {
  const parsed = ScanForm.safeParse(given);
  if (!parsed.success) return { ok: false, fieldErrors: z.flattenError(parsed.error).fieldErrors as Record<string, string[]> };
  const config: ScanConfig = parsed.data;
  if (config.enabled) {
    try {
      await scannerVersion(addressOf(config));
    } catch (err) {
      return { ok: false, error: `Nothing was changed: the scanner at ${config.host}:${config.port} does not answer. ${err instanceof Error ? err.message : ""}`.trim() };
    }
  }
  await saveSetting("malwareScan", config);
  await audit({ actorId, action: "update", entityType: "Setting.malwareScan", changes: config });
  return { ok: true, config };
}

/**
 * Tries the scanner at the saved address, whether scanning is on or not: it must say what it is,
 * name the harmless test file every scanner knows, and pass a clean one. Returns what to tell.
 */
export async function testScanner(config?: ScanConfig): Promise<{ ok: true; message: string } | { ok: false; error: string }> {
  const c = config ?? (await scanConfig());
  const at = addressOf(c);
  try {
    const scanner = await scannerVersion(at);
    const bad = await scanBytes(testFile(), at, SCAN_TIMEOUT_MS);
    if (bad.clean) return { ok: false, error: `${scanner.version} at ${c.host}:${c.port} answered, but did not recognise the standard test file. Its signatures may be missing: look at the scanner's log.` };
    const good = await scanBytes(Buffer.from("A clean test file from the service desk.\n"), at, SCAN_TIMEOUT_MS);
    if (!good.clean) return { ok: false, error: `${scanner.version} named a clean test file (${good.signature}). Something is wrong with the scanner.` };
    return { ok: true, message: `The scanner works: ${scanner.version} found the test file (${bad.signature}) and passed a clean one.` };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err) };
  }
}
