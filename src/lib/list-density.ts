// Phase 214: the reference's Table Settings "Display density": Compact or Comfort rows, each
// person's own choice per list, kept on their user record as the refresh frequency is (Phase 193).
// Comfort is the rows every list had before, so nobody's lists change until they choose. Pure.
import { REFRESH_LISTS } from "./list-refresh";

/**
 * The lists whose Table settings offer it: the same as the refresh frequency's, and (Phase 356) the
 * portal's request list, which has a density and no refresh frequency.
 */
export const DENSITY_LISTS = [...REFRESH_LISTS, "portalRequests"] as const;
export type DensityList = (typeof DENSITY_LISTS)[number];
export const isDensityList = (v: unknown): v is DensityList => typeof v === "string" && (DENSITY_LISTS as readonly string[]).includes(v);

export const DENSITIES = { compact: "Compact", comfort: "Comfort" } as const;
export type ListDensity = keyof typeof DENSITIES;
export const isListDensity = (v: unknown): v is ListDensity => typeof v === "string" && Object.hasOwn(DENSITIES, v);

/** The stored choices, keeping only known lists set to Compact (Comfort is the default). */
function cleaned(saved: unknown): Partial<Record<DensityList, "compact">> {
  const out: Partial<Record<DensityList, "compact">> = {};
  if (!saved || typeof saved !== "object" || Array.isArray(saved)) return out;
  for (const [k, v] of Object.entries(saved)) if (isDensityList(k) && v === "compact") out[k] = "compact";
  return out;
}

/** This person's choice for a list; Comfort when they made none. */
export function densityFor(saved: unknown, list: DensityList): ListDensity {
  return cleaned(saved)[list] ?? "comfort";
}

/** The stored choices with one list changed; Comfort leaves the list out. */
export function withDensity(saved: unknown, list: DensityList, density: ListDensity): Partial<Record<DensityList, "compact">> {
  const out = cleaned(saved);
  if (density === "compact") out[list] = "compact";
  else delete out[list];
  return out;
}
