// Phase 431: run by scripts/vault-key.sh inside the running web container, whose settings hold the keys:
//   tsx src/lib/vault/cli.ts state        where the vault's keys stand: short names and counts, never a key
//   tsx src/lib/vault/cli.ts can-change   ends with 0 when a change of key may start, 1 and the reason when not
//   tsx src/lib/vault/cli.ts can-finish   ends with 0 when the previous key may be removed, 1 and the reason when not
// It reads only the start of each sealed value. It opens nothing and changes nothing.
import { db } from "@/lib/db";
import { previousKeyFree, vaultKeyState, type VaultKeyState } from "./key-state";

/** One line a script can read, then the same in words. Pure. */
export function stateLines(s: VaultKeyState): string[] {
  return [
    `key=${s.keyId} previous=${s.previousId ?? "none"} total=${s.total} current=${s.current} previous_sealed=${s.previous} older=${s.older} unreadable=${s.unreadable}`,
    `The key in use (${s.keyId}) sealed ${s.current} of ${s.total} kept values.`,
    ...(s.previousId ? [`The previous key (${s.previousId}) is still held; ${s.previous} need it.`] : []),
    ...(s.older ? [`${s.older} were kept before values named their key: seal everything again in the desk (Passwords > Vault key).`] : []),
    ...(s.unreadable ? [`${s.unreadable} name a key this server does not hold${s.missingKeys.filter((k) => k !== "?").length ? ` (${s.missingKeys.filter((k) => k !== "?").join(", ")})` : ""}: nobody can read them here.`] : []),
  ];
}

/** Whether a change of key may start, and why not. Pure. */
export function changeAllowed(s: VaultKeyState): { ok: true } | { ok: false; why: string } {
  if (s.previousId) return { ok: false, why: "A change of key is already under way: a previous key is set. Seal everything again in the desk, then finish it." };
  if (s.unreadable) return { ok: false, why: `${s.unreadable} kept ${s.unreadable === 1 ? "value names" : "values name"} a key this server does not hold. Put that key back first (deployment guide, Passwords): after a change it would be one key further away.` };
  return { ok: true };
}

async function main() {
  const mode = process.argv[2];
  if (mode !== "state" && mode !== "can-change" && mode !== "can-finish") throw new Error("Usage: tsx src/lib/vault/cli.ts state | can-change | can-finish");
  const state = await vaultKeyState();
  if (!state) {
    console.error("The password vault is off: this server has no VAULT_KEY.");
    process.exitCode = 3;
    return;
  }
  if (mode === "state") {
    console.log(stateLines(state).join("\n"));
    return;
  }
  const verdict = mode === "can-change" ? changeAllowed(state) : previousKeyFree(state);
  const refused = "ok" in verdict ? (verdict.ok ? null : verdict.why) : verdict.free ? null : verdict.why;
  if (refused) {
    console.error(refused);
    process.exitCode = 1;
  }
}

// Only when run as a program: the tests import the pure parts.
if (process.argv[1]?.replace(/\\/g, "/").endsWith("src/lib/vault/cli.ts")) {
  main()
    .catch((e) => {
      console.error(e instanceof Error ? e.message : e);
      process.exitCode = 2;
    })
    .finally(() => db.$disconnect().catch(() => {}));
}
