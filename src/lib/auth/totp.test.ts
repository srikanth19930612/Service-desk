import { describe, expect, it } from "vitest";
import {
  base32Decode,
  base32Encode,
  cleanCode,
  groupSecret,
  hashRecoveryCode,
  looksLikeRecoveryCode,
  matchTotp,
  newRecoveryCodes,
  newTotpSecret,
  normaliseRecoveryCode,
  OTPAUTH_QR_MAX,
  otpauthUri,
  totpCode,
  totpStep,
} from "./totp";
import { qrMatrix } from "../labels/qr";

// RFC 6238 Appendix B, the SHA-1 rows: the 20-byte ASCII seed and eight-digit codes.
const SEED = Buffer.from("12345678901234567890", "ascii");
const VECTORS: [number, string][] = [
  [59, "94287082"],
  [1111111109, "07081804"],
  [1111111111, "14050471"],
  [1234567890, "89005924"],
  [2000000000, "69279037"],
  [20000000000, "65353130"],
];

describe("TOTP codes", () => {
  it("matches the RFC 6238 test vectors", () => {
    for (const [seconds, code] of VECTORS) expect(totpCode(SEED, totpStep(seconds * 1000), 8)).toBe(code);
  });

  it("reads and writes base32 both ways, as people type it", () => {
    expect(base32Encode(SEED)).toBe("GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ");
    expect(base32Decode("gezd gnbv-gy3t qojq gezd gnbv gy3t qojq").equals(SEED)).toBe(true);
    expect(() => base32Decode("not base32!")).toThrow();
    const secret = newTotpSecret();
    expect(secret).toMatch(/^[A-Z2-7]{32}$/);
    expect(base32Decode(secret)).toHaveLength(20);
    expect(groupSecret("ABCDEFGH")).toBe("ABCD EFGH");
  });

  it("accepts the code of this step or one either side, and says which step it was", () => {
    const secret = base32Encode(SEED);
    const at = 1_111_111_111_000;
    const step = totpStep(at);
    const code = (s: number) => totpCode(SEED, s);
    expect(matchTotp(secret, code(step), at)).toBe(step);
    expect(matchTotp(secret, code(step - 1), at)).toBe(step - 1);
    expect(matchTotp(secret, code(step + 1), at)).toBe(step + 1);
    expect(matchTotp(secret, code(step - 2), at)).toBeNull();
    expect(matchTotp(secret, `${code(step).slice(0, 3)} ${code(step).slice(3)}`, at)).toBe(step);
    expect(matchTotp(secret, "12345", at)).toBeNull();
    expect(matchTotp(secret, "abcdef", at)).toBeNull();
    expect(cleanCode("123-456")).toBe("123456");
    expect(cleanCode("1234567")).toBeNull();
  });

  it("builds the link authenticator apps read, with the issuer and account encoded", () => {
    const uri = otpauthUri("JBSWY3DPEHPK3PXP", "ana@example.com", "Acme Service Desk");
    expect(uri).toBe("otpauth://totp/Acme%20Service%20Desk:ana%40example.com?secret=JBSWY3DPEHPK3PXP&issuer=Acme%20Service%20Desk&algorithm=SHA1&digits=6&period=30");
    expect(otpauthUri("JBSWY3DPEHPK3PXP", "a@b.c", "A:B&C")).toContain("otpauth://totp/A%3AB%26C:a%40b.c?");
  });

  it("keeps the link small enough for a QR code, even with the longest desk name in another script", () => {
    // 80 characters (the most the desk's name may have), each 4 bytes in UTF-8.
    const issuer = "\u{1F600}".repeat(80);
    const account = `${"a".repeat(64)}@${"b".repeat(180)}.example`;
    const uri = otpauthUri(newTotpSecret(), account, issuer);
    expect(uri.length).toBeLessThanOrEqual(OTPAUTH_QR_MAX);
    expect(qrMatrix(uri, OTPAUTH_QR_MAX).length).toBeGreaterThan(21);
    // Only the first 30 characters of the name are kept.
    expect(decodeURIComponent(new URL(uri.replace("otpauth:", "https:")).searchParams.get("issuer")!)).toBe("\u{1F600}".repeat(30));
  });
});

describe("recovery codes", () => {
  it("makes ten different codes, each typed back with or without the dash or case", () => {
    const codes = newRecoveryCodes();
    expect(codes).toHaveLength(10);
    expect(new Set(codes).size).toBe(10);
    for (const c of codes) expect(c).toMatch(/^[a-z2-7]{5}-[a-z2-7]{5}$/);
    const [c] = codes;
    expect(hashRecoveryCode(c.toUpperCase().replace("-", " "))).toBe(hashRecoveryCode(c));
    expect(hashRecoveryCode(c)).toMatch(/^[0-9a-f]{64}$/);
    expect(normaliseRecoveryCode("abc")).toBeNull();
  });

  it("tells a recovery code from an app code", () => {
    expect(looksLikeRecoveryCode("abcde-fghij")).toBe(true);
    expect(looksLikeRecoveryCode("123456")).toBe(false);
    expect(looksLikeRecoveryCode("123 456")).toBe(false);
  });
});
