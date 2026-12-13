// The asset list's views and filters from its address, shared with the Assets dashboard (Phase 367)
// so a dashboard count and the list it opens are the same filter. Pure: the caller adds the person's
// scope, the search and an asset group (which needs the database).
import type { Prisma, ProductKind } from "@/generated/prisma/client";

type AssetKind = ProductKind;
const KINDS: string[] = ["IT", "NON_IT", "COMPONENT"];
const isKind = (v: unknown): v is ProductKind => typeof v === "string" && KINDS.includes(v);

export const ASSET_VIEWS = {
  all: "All",
  in_store: "In store",
  in_use: "In use",
  loans: "On loan",
  overdue: "Overdue loans",
  warranty: "Warranty ending (60 days)",
  unconfirmed: "Not yet confirmed",
  trash: "Trash",
} as const;
export type AssetView = keyof typeof ASSET_VIEWS;

/** What the asset list reads from its address (besides the search, the group and the page). */
export type AssetListParams = {
  view: AssetView;
  type: string;
  kind: AssetKind | null;
  /** Phase 367: a site's id, or "none" for assets without a site. */
  site: string;
  /** Phase 367: an asset state's id. */
  state: string;
};

const ID = /^[A-Za-z0-9_-]{1,40}$/;
const idOf = (v: unknown) => (typeof v === "string" && ID.test(v) ? v : "");

export function parseAssetListParams(sp: Record<string, string | string[] | undefined>): AssetListParams {
  const view = typeof sp.view === "string" && Object.hasOwn(ASSET_VIEWS, sp.view) ? (sp.view as AssetView) : "all";
  return { view, type: idOf(sp.type), kind: isKind(sp.kind) ? sp.kind : null, site: idOf(sp.site), state: idOf(sp.state) };
}

const DAY = 86_400_000;

/** The view's own filter (trash adds nothing: the page swaps the scope for the deleted ones). */
export function assetViewWhere(view: AssetView, now: Date): Prisma.AssetWhereInput {
  switch (view) {
    case "in_store":
      return { state: { systemKey: "in_store" } };
    case "in_use":
      return { state: { systemKey: "in_use" } };
    case "loans":
      return { loans: { some: { returnedAt: null } } };
    case "overdue":
      return { loans: { some: { returnedAt: null, dueAt: { lt: now } } } };
    case "warranty":
      return { warrantyExpiry: { gte: now, lte: new Date(now.getTime() + 60 * DAY) } };
    case "unconfirmed":
      return { acknowledgements: { some: { status: { in: ["PENDING", "REJECTED"] } } } };
    case "all":
    case "trash":
      return {};
  }
}

/** The view, product type, kind, site and state filters together. */
export function assetFilterWhere(p: AssetListParams, now: Date): Prisma.AssetWhereInput {
  return {
    AND: [
      assetViewWhere(p.view, now),
      p.type ? { product: { productTypeId: p.type } } : {},
      p.kind ? { product: { productType: { kind: p.kind } } } : {},
      p.site ? { siteId: p.site === "none" ? null : p.site } : {},
      p.state ? { stateId: p.state } : {},
    ],
  };
}

/** The list's address for these filters (the defaults left out). */
export function assetListHref(p: Partial<AssetListParams>): string {
  const q = new URLSearchParams();
  if (p.view && p.view !== "all") q.set("view", p.view);
  if (p.kind) q.set("kind", p.kind);
  if (p.type) q.set("type", p.type);
  if (p.site) q.set("site", p.site);
  if (p.state) q.set("state", p.state);
  const s = q.toString();
  return s ? `/assets?${s}` : "/assets";
}
