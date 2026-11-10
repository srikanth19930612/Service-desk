import { createHash } from "node:crypto";

/** Tokens (sessions, reset links) are stored only as SHA-256 hashes. */
export function hashToken(token: string) {
  return createHash("sha256").update(token).digest("hex");
}
