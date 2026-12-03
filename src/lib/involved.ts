// "Assets involved" and "CIs involved" on problems, changes and releases: the choices a form
// offers and what a submitted form chose, both limited to what the person may see.
import type { Prisma } from "@/generated/prisma/client";
import { assetWhereFor } from "@/lib/assets/scope";
import { ciWhereFor } from "@/lib/cmdb/service";
import { db } from "@/lib/db";
import type { ScopedUser } from "@/lib/requests/scope";

export type InvolvedOptions = { assets: { value: string; label: string }[]; cis: { value: string; label: string }[] };
/**
 * `keepsUnseen` (Phase 312): an edit form, whose save keeps the links it cannot offer (Phase 278); the
 * pickers then say how many there are. A new record only links what it was given.
 */
export type Involved = { options: InvolvedOptions; assetIds: string[]; ciIds: string[]; keepsUnseen?: boolean };

/** The most of each offered besides the record's own links; the record pages link more one by one. */
const OFFERED = 1000;

/**
 * Up to a thousand of each, alphabetically, and (Phase 278) every one the record already links that
 * the person may see, however far down the alphabet: a link missing from the choices would be
 * unlinked on save. End-of-life CIs are offered only when the record already has them.
 */
export async function involvedOptions(user: ScopedUser, linkedCiIds: string[] = [], linkedAssetIds: string[] = []): Promise<InvolvedOptions> {
  const assetScope = assetWhereFor(user, "view");
  const ciScope = ciWhereFor(user, "view");
  const assetSelect = { id: true, tag: true, name: true } as const;
  const ciSelect = { id: true, name: true, state: { select: { type: true } } } as const;
  const [assets, linkedAssets, cis, linkedCis] = await Promise.all([
    assetScope ? db.asset.findMany({ where: assetScope, select: assetSelect, orderBy: { tag: "asc" }, take: OFFERED }) : [],
    assetScope && linkedAssetIds.length ? db.asset.findMany({ where: { AND: [assetScope, { id: { in: linkedAssetIds } }] }, select: assetSelect }) : [],
    ciScope ? db.ci.findMany({ where: { AND: [ciScope, { state: { type: "ACTIVE" } }] }, select: ciSelect, orderBy: { name: "asc" }, take: OFFERED }) : [],
    ciScope && linkedCiIds.length ? db.ci.findMany({ where: { AND: [ciScope, { id: { in: linkedCiIds } }] }, select: ciSelect }) : [],
  ]);
  const merged = <T extends { id: string }>(list: T[], extra: T[], key: (x: T) => string) =>
    [...new Map([...list, ...extra].map((x) => [x.id, x])).values()].sort((a, b) => key(a).localeCompare(key(b)));
  return {
    assets: merged(assets, linkedAssets, (a) => a.tag).map((a) => ({ value: a.id, label: `${a.tag} · ${a.name}` })),
    cis: merged(cis, linkedCis, (c) => c.name).map((c) => ({ value: c.id, label: c.state.type === "END_OF_LIFE" ? `${c.name} (end of life)` : c.name })),
  };
}

/** The chosen ids when the form had the fields; a form without them leaves the record's links alone. */
export async function readInvolved(formData: FormData, user: ScopedUser): Promise<{ assetIds?: string[]; ciIds?: string[] }> {
  const out: { assetIds?: string[]; ciIds?: string[] } = {};
  if (formData.has("assetIdsPresent")) {
    const ids = formData.getAll("assetIds").map(String).filter(Boolean);
    const scope = assetWhereFor(user, "view");
    out.assetIds = scope && ids.length ? (await db.asset.findMany({ where: { AND: [scope, { id: { in: ids } }] }, select: { id: true } })).map((a) => a.id) : [];
  }
  if (formData.has("ciIdsPresent")) {
    const ids = formData.getAll("ciIds").map(String).filter(Boolean);
    const scope = ciWhereFor(user, "view");
    out.ciIds = scope && ids.length ? (await db.ci.findMany({ where: { AND: [scope, { id: { in: ids } }] }, select: { id: true } })).map((c) => c.id) : [];
  }
  return out;
}

/**
 * Phase 278: what an edit form's "Assets involved" and "CIs involved" could show the person (their
 * view scope; null when they see none). Links outside it were never on the form, so the save keeps them.
 */
export type InvolvedWithin = { assets: Prisma.AssetWhereInput | null; cis: Prisma.CiWhereInput | null };

export function involvedWithin(user: ScopedUser): InvolvedWithin {
  return { assets: assetWhereFor(user, "view"), cis: ciWhereFor(user, "view") };
}
