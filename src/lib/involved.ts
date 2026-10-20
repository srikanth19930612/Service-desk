// "Assets involved" and "CIs involved" on problems, changes and releases: the choices a form
// offers and what a submitted form chose, both limited to what the person may see.
import { assetWhereFor } from "@/lib/assets/scope";
import { ciWhereFor } from "@/lib/cmdb/service";
import { db } from "@/lib/db";
import type { ScopedUser } from "@/lib/requests/scope";

export type InvolvedOptions = { assets: { value: string; label: string }[]; cis: { value: string; label: string }[] };
export type Involved = { options: InvolvedOptions; assetIds: string[]; ciIds: string[] };

/**
 * Up to a thousand of each, alphabetically; the record pages link more one by one. End-of-life
 * CIs are offered only when the record already has them (`linkedCiIds`), so an edit keeps them.
 */
export async function involvedOptions(user: ScopedUser, linkedCiIds: string[] = []): Promise<InvolvedOptions> {
  const assetScope = assetWhereFor(user, "view");
  const ciScope = ciWhereFor(user, "view");
  const [assets, cis] = await Promise.all([
    assetScope ? db.asset.findMany({ where: assetScope, select: { id: true, tag: true, name: true }, orderBy: { tag: "asc" }, take: 1000 }) : [],
    ciScope
      ? db.ci.findMany({
          where: { AND: [ciScope, { OR: [{ state: { type: "ACTIVE" } }, { id: { in: linkedCiIds } }] }] },
          select: { id: true, name: true, state: { select: { type: true } } },
          orderBy: { name: "asc" },
          take: 1000,
        })
      : [],
  ]);
  return {
    assets: assets.map((a) => ({ value: a.id, label: `${a.tag} · ${a.name}` })),
    cis: cis.map((c) => ({ value: c.id, label: c.state.type === "END_OF_LIFE" ? `${c.name} (end of life)` : c.name })),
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
