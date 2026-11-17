// Phase 214: the reference's Table Settings "Display density": Compact or Comfort rows, each
// person's own choice per list, kept on their user record as the refresh frequency is (Phase 193).
// Comfort is the rows every list had before, so nobody's lists change until they choose. Pure.
import { isRefreshList, type RefreshList } from "./list-refresh";

/** The lists whose Table settings offer it: the same as the refresh frequency's. */
export type DensityList = RefreshList;
export const isDensityList = isRefreshList;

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
