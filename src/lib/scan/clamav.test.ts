// Phase 432: the desk's side of the conversation with a ClamAV daemon, tried against a stand-in
// on a port of this machine (./fake-scanner): what is sent arrives whole, a verdict is read as
// one, and anything that is not a verdict is an error and never "clean".
import { createHash, randomBytes } from "node:crypto";
import { createServer } from "node:net";
import { afterEach, describe, expect, it } from "vitest";
import { parseReply, parseVersion, scanBytes, ScannerError, scannerVersion, testFile } from "./clamav";
import { startFakeScanner, type FakeScanner } from "./fake-scanner";

let fake: FakeScanner | null = null;
afterEach(async () => {
  await fake?.close();
  fake = null;
});

/** A port of this machine where nothing listens. */
async function deadPort() {
  const server = createServer();
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address() as { port: number };
  await new Promise<void>((resolve) => server.close(() => resolve()));
  return port;
}

describe("what the scanner says", () => {
  it("reads a verdict, and takes nothing else for one", () => {
    expect(parseReply("stream: OK")).toEqual({ clean: true });
    expect(parseReply("stream: Win.Test.EICAR_HDB-1 FOUND\n")).toEqual({ clean: false, signature: "Win.Test.EICAR_HDB-1" });
    // Errors, an empty answer and anything unexpected: not a verdict, so never clean.
    for (const said of ["INSTREAM size limit exceeded. ERROR", "", "stream: OK and more", "UNKNOWN COMMAND", "OK"]) {
      expect(() => parseReply(said), said).toThrow(ScannerError);
    }
    // A name of absurd length is cut, not trusted.
    expect((parseReply(`stream: ${"A".repeat(500)} FOUND`) as { signature: string }).signature).toHaveLength(200);
  });

  it("reads the scanner's version and the date of its signatures", () => {
    expect(parseVersion("ClamAV 1.4.1/27500/Tue Dec 22 09:27:12 2026")).toEqual({ version: "ClamAV 1.4.1", signatures: new Date("2026-12-22T09:27:12Z") });
    // No signatures loaded yet: a version alone.
    expect(parseVersion("ClamAV 1.4.1")).toEqual({ version: "ClamAV 1.4.1", signatures: null });
    expect(parseVersion("ClamAV 1.4.1/27500/not a date")).toEqual({ version: "ClamAV 1.4.1", signatures: null });
    // Something else answers on that port: not a scanner.
    for (const said of ["220 mail.example ESMTP", "", "HTTP/1.1 400 Bad Request"]) expect(() => parseVersion(said), said).toThrow(ScannerError);
  });

  it("has the standard test file in one piece only at run time", () => {
    const file = testFile();
    expect(file).toHaveLength(68);
    expect(file.subarray(0, 4).toString("latin1")).toBe("X5O!");
    expect(createHash("sha256").update(file).digest("hex")).toBe("275a021bbfb6489e54d471899f7db9d1663fc695ec2fe2a2c4538aabf651fd0f");
  });
});

describe("a scan", () => {
  it("passes a clean file, names a bad one, and sends every byte once", async () => {
    fake = await startFakeScanner({ marker: "BAD-BAD-BAD" });
    const at = { host: fake.host, port: fake.port };
    expect(await scanBytes(Buffer.from("a clean file"), at)).toEqual({ clean: true });
    expect(await scanBytes(Buffer.from("this one is BAD-BAD-BAD inside"), at)).toEqual({ clean: false, signature: "Fake.Marker" });
    expect(await scanBytes(testFile(), at)).toEqual({ clean: false, signature: "Eicar-Test-Signature" });

    // Larger than one piece, and not a whole number of pieces: what arrives is what was sent.
    const big = randomBytes(3 * 64 * 1024 + 4321);
    expect(await scanBytes(big, at)).toEqual({ clean: true });
    expect(fake.seen.at(-1)).toEqual({ bytes: big.length, sha256: createHash("sha256").update(big).digest("hex"), found: false });
    // The marker across the border of two pieces is still found: the stream is one file.
    const split = Buffer.concat([Buffer.alloc(64 * 1024 - 5, 32), Buffer.from("BAD-BAD-BAD")]);
    expect(await scanBytes(split, at)).toEqual({ clean: false, signature: "Fake.Marker" });
    expect(fake.seen).toHaveLength(5);
  });

  it("says what the scanner is", async () => {
    fake = await startFakeScanner({ version: "ClamAV 1.4.7/28221/Thu Dec 24 08:10:00 2026" });
    expect(await scannerVersion({ host: fake.host, port: fake.port })).toEqual({ version: "ClamAV 1.4.7", signatures: new Date("2026-12-24T08:10:00Z") });
  });

  it("is an error, never a clean file, when the scanner does not give a verdict", async () => {
    const data = Buffer.from("a file");
    fake = await startFakeScanner({ mode: "error" });
    await expect(scanBytes(data, { host: fake.host, port: fake.port })).rejects.toThrow(/size limit exceeded/);
    await fake.close();

    fake = await startFakeScanner({ mode: "hangup" });
    await expect(scanBytes(data, { host: fake.host, port: fake.port })).rejects.toBeInstanceOf(ScannerError);
    await fake.close();

    fake = await startFakeScanner({ mode: "silent" });
    await expect(scanBytes(data, { host: fake.host, port: fake.port }, 300)).rejects.toThrow(/did not answer in time/);
    await expect(scannerVersion({ host: fake.host, port: fake.port }, 300)).rejects.toBeInstanceOf(ScannerError);

    await expect(scanBytes(data, { host: "127.0.0.1", port: await deadPort() }, 2000)).rejects.toThrow(/cannot be reached/);
  });
});
