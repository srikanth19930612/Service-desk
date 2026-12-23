// Phase 422: makes a password. Pure but for the random source it is handed: the browser's
// crypto.getRandomValues on the form, node's on the server and in tests.

export type GeneratorOptions = { length: number; upper: boolean; lower: boolean; digits: boolean; symbols: boolean; avoidLookAlikes: boolean };
export const GENERATOR_DEFAULTS: GeneratorOptions = { length: 20, upper: true, lower: true, digits: true, symbols: true, avoidLookAlikes: true };
export const GENERATOR_MIN = 8;
export const GENERATOR_MAX = 64;

const SETS = { upper: "ABCDEFGHIJKLMNOPQRSTUVWXYZ", lower: "abcdefghijklmnopqrstuvwxyz", digits: "0123456789", symbols: "!@#$%^&*-_=+?" } as const;
const LOOK_ALIKES = new Set("O0oIl1|".split(""));

type Random = (values: Uint32Array) => Uint32Array;

/** An index below `n` with every index equally likely (no modulo bias). */
function below(n: number, random: Random): number {
  const limit = Math.floor(0x1_0000_0000 / n) * n;
  const one = new Uint32Array(1);
  for (;;) {
    random(one);
    if (one[0] < limit) return one[0] % n;
  }
}

/** A password with at least one character of each chosen set, in random order. */
export function generatePassword(options: Partial<GeneratorOptions>, random: Random): string {
  const o = { ...GENERATOR_DEFAULTS, ...options };
  const length = Math.min(GENERATOR_MAX, Math.max(GENERATOR_MIN, Math.floor(o.length) || GENERATOR_DEFAULTS.length));
  const chosen = (["upper", "lower", "digits", "symbols"] as const).filter((k) => o[k]);
  const sets = (chosen.length ? chosen : (["lower", "digits"] as const)).map((k) => SETS[k].split("").filter((c) => !o.avoidLookAlikes || !LOOK_ALIKES.has(c)));
  const all = sets.flat();
  const out: string[] = sets.map((set) => set[below(set.length, random)]);
  while (out.length < length) out.push(all[below(all.length, random)]);
  // Shuffle, so the first characters are not always one of each set in the same order.
  for (let i = out.length - 1; i > 0; i--) {
    const j = below(i + 1, random);
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out.join("");
}