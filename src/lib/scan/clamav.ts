// Phase 432: talking to a ClamAV daemon (clamd) over TCP. A file is sent with the INSTREAM
// command: "zINSTREAM\0", then the bytes in pieces, each with its length in front (4 bytes, big
// endian), then a piece of length 0. clamd answers "stream: OK" or "stream: <name> FOUND".
// Nothing here knows about settings or files on disk: it takes bytes and an address.
import { connect, type Socket } from "node:net";

export type ScannerAddress = { host: string; port: number };
export type ScanVerdict = { clean: true } | { clean: false; signature: string };

/** The scanner did not answer, or answered with an error: nothing is known about the file. */
export class ScannerError extends Error {}

const PIECE = 64 * 1024;
const MAX_ANSWER = 4096;

/** One command and its answer. The answer ends at a zero byte (the "z" form of a command) or when clamd hangs up. */
function exchange(at: ScannerAddress, timeoutMs: number, send: (socket: Socket) => void): Promise<string> {
  return new Promise((resolve, reject) => {
    const socket = connect({ host: at.host, port: at.port });
    const answer: Buffer[] = [];
    let size = 0;
    let over = false;
    const finish = (err: Error | null) => {
      if (over) return;
      over = true;
      clearTimeout(deadline);
      socket.destroy();
      if (err) reject(err);
      else resolve(Buffer.concat(answer).toString("utf8").replace(/\0[\s\S]*$/, "").trim());
    };
    // Both a silence and the whole exchange have a limit: an answer that trickles in must not hold a request open.
    const late = () => finish(new ScannerError("The malware scanner did not answer in time."));
    const deadline = setTimeout(late, timeoutMs);
    socket.setTimeout(timeoutMs, late);
    socket.once("connect", () => send(socket));
    socket.on("data", (data: Buffer) => {
      answer.push(data);
      size += data.length;
      if (data.includes(0)) finish(null);
      // A verdict is one short line: whatever sends more is no scanner.
      else if (size > MAX_ANSWER) finish(new ScannerError("The malware scanner answered with more than a verdict."));
    });
    socket.once("end", () => finish(answer.length ? null : new ScannerError("The malware scanner closed the connection without an answer.")));
    // clamd hangs up on a stream over its size limit after saying so: the answer it gave counts, not the broken pipe.
    socket.once("error", (err: NodeJS.ErrnoException) => finish(answer.length ? null : new ScannerError(`The malware scanner cannot be reached (${err.code ?? err.message}).`)));
  });
}

/**
 * A file the scanner did not look through to the end because it is over one of its limits (size,
 * files in an archive, archives inside archives). Reported as found when the scanner is told to
 * (AlertExceedsMax): it is refused, but it is no threat that was seen. Pure.
 */
export const beyondLimits = (signature: string) => /^Heuristics\.Limits\.Exceeded/.test(signature);

/** What clamd said about a stream. Pure. Throws ScannerError for anything but a verdict. */
export function parseReply(reply: string): ScanVerdict {
  const text = reply.trim();
  if (/^stream: OK$/.test(text)) return { clean: true };
  const found = /^stream: (.+) FOUND$/.exec(text);
  if (found) return { clean: false, signature: found[1].slice(0, 200) };
  throw new ScannerError(`The malware scanner answered: ${text.slice(0, 200) || "nothing"}`);
}

/** Has clamd look at these bytes. Nothing is written to disk on either side. */
export async function scanBytes(data: Uint8Array, at: ScannerAddress, timeoutMs = 30_000): Promise<ScanVerdict> {
  const reply = await exchange(at, timeoutMs, (socket) => {
    socket.write("zINSTREAM\0");
    for (let from = 0; from < data.length; from += PIECE) {
      const piece = data.subarray(from, from + PIECE);
      const length = Buffer.alloc(4);
      length.writeUInt32BE(piece.length);
      socket.write(length);
      socket.write(piece);
    }
    socket.write(Buffer.alloc(4));
  });
  return parseReply(reply);
}

export type ScannerVersion = { version: string; signatures: Date | null };

/** "ClamAV 1.4.1/27500/Tue Dec 22 09:27:12 2026": the program's version and when its signatures were made. Pure. */
export function parseVersion(reply: string): ScannerVersion {
  const [version, , made] = reply.trim().split("/");
  if (!/^ClamAV \S+/.test(version ?? "")) throw new ScannerError(`This is not a ClamAV scanner: it answered ${reply.trim().slice(0, 100) || "nothing"}`);
  const at = made ? new Date(`${made} UTC`) : null;
  return { version: version.slice(0, 60), signatures: at && !Number.isNaN(at.getTime()) ? at : null };
}

export async function scannerVersion(at: ScannerAddress, timeoutMs = 5_000): Promise<ScannerVersion> {
  return parseVersion(await exchange(at, timeoutMs, (socket) => socket.write("zVERSION\0")));
}

/**
 * The industry's harmless test file (EICAR): every scanner reports it, and it does nothing. Put together here from
 * two halves, so that no file of this program holds it whole and a scanner on a developer's machine leaves the source alone.
 */
export function testFile(): Buffer {
  return Buffer.from(["X5O!P%@AP[4\\PZX54(P^)7CC)7}$EICAR-STANDARD-", "ANTIVIRUS-TEST-FILE!$H+H*"].join(""), "latin1");
}
