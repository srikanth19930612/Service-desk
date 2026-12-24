// Phase 432: a stand-in for the ClamAV daemon, for the tests only. It speaks the three commands
// the desk uses (VERSION, PING, INSTREAM) on a port of this machine, names a stream that holds a
// marker text or is the standard test file, and keeps what it was sent so a test can see that a
// file went to it once and whole. Nothing here runs in the desk itself.
import { createHash } from "node:crypto";
import { createServer, type Socket } from "node:net";
import { testFile } from "./clamav";

export type FakeScanner = {
  host: "127.0.0.1";
  port: number;
  /** Every stream it was asked to judge, in order. */
  seen: { bytes: number; sha256: string; found: boolean }[];
  close(): Promise<void>;
};

export type FakeScannerOptions = {
  /** A stream that holds this text is named "Fake.Marker". */
  marker?: string;
  /** A stream that holds this text gets an error for an answer, as from a file clamd cannot handle; other streams are judged. */
  errorOn?: string;
  /** A stream that holds this text is named as over the scanner's limits (what AlertExceedsMax makes clamd say). */
  overLimitOn?: string;
  /** After this many streams it hangs up on everyone, as a scanner that went away mid-mail. */
  goneAfter?: number;
  /** What it says of itself. */
  version?: string;
  /**
   * normal: answers as clamd does. silent: takes everything and never answers. hangup: closes at
   * once. error: answers every stream with clamd's size-limit error. blind: finds nothing, ever.
   */
  mode?: "normal" | "silent" | "hangup" | "error" | "blind";
};

export async function startFakeScanner(options: FakeScannerOptions = {}): Promise<FakeScanner> {
  const mode = options.mode ?? "normal";
  const version = options.version ?? `ClamAV 1.4.0/27500/${new Date().toUTCString().replace(/^(\w+), (\d+) (\w+) (\d+) ([\d:]+) GMT$/, "$1 $3 $2 $5 $4")}`;
  const seen: FakeScanner["seen"] = [];
  const open = new Set<Socket>();

  const server = createServer((socket) => {
    open.add(socket);
    socket.on("close", () => open.delete(socket));
    socket.on("error", () => {});
    if (mode === "hangup" || (options.goneAfter !== undefined && seen.length >= options.goneAfter)) return void socket.destroy();
    let held = Buffer.alloc(0);
    let stream: Buffer[] | null = null;
    socket.on("data", (data: Buffer) => {
      if (mode === "silent") return;
      held = Buffer.concat([held, data]);
      if (!stream) {
        const end = held.indexOf(0);
        if (end < 0) return;
        const command = held.subarray(0, end).toString("latin1");
        held = held.subarray(end + 1);
        if (command === "zVERSION") return void socket.end(`${version}\0`);
        if (command === "zPING") return void socket.end("PONG\0");
        if (command !== "zINSTREAM") return void socket.end("UNKNOWN COMMAND\0");
        stream = [];
      }
      // Pieces: four bytes of length, then that many bytes; a length of 0 ends the stream.
      while (held.length >= 4) {
        const length = held.readUInt32BE(0);
        if (length === 0) {
          const whole = Buffer.concat(stream);
          const found =
            mode === "blind" ? null : whole.equals(testFile()) ? "Eicar-Test-Signature" : options.marker && whole.includes(options.marker) ? "Fake.Marker" : options.overLimitOn && whole.includes(options.overLimitOn) ? "Heuristics.Limits.Exceeded.MaxFileSize" : null;
          seen.push({ bytes: whole.length, sha256: createHash("sha256").update(whole).digest("hex"), found: found !== null });
          const broken = mode === "error" || (options.errorOn !== undefined && whole.includes(options.errorOn));
          return void socket.end(broken ? "INSTREAM size limit exceeded. ERROR\0" : found ? `stream: ${found} FOUND\0` : "stream: OK\0");
        }
        if (held.length < 4 + length) return;
        stream.push(held.subarray(4, 4 + length));
        held = held.subarray(4 + length);
      }
    });
  });

  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", resolve);
  });
  const address = server.address();
  if (!address || typeof address === "string") throw new Error("The stand-in scanner has no port.");
  return {
    host: "127.0.0.1",
    port: address.port,
    seen,
    close: () =>
      new Promise<void>((resolve) => {
        for (const socket of open) socket.destroy();
        server.close(() => resolve());
      }),
  };
}
