// The asset tree beside the asset list: product kinds, then product types, with counts of the
// assets the person can see (counted within their scope, so the tree never reveals others).
import type { TreeNode } from "@/components/tree-panel";
import type { ProductKind } from "@/generated/prisma/client";
import { db } from "@/lib/db";
import type { ScopedUser } from "@/lib/requests/scope";
import { assetWhereFor } from "./scope";

export const KIND_LABEL: Record<ProductKind, string> = { IT: "IT assets", NON_IT: "Non-IT assets", COMPONENT: "Components" };
export const KINDS = Object.keys(KIND_LABEL) as ProductKind[];
export const isKind = (v: unknown): v is ProductKind => typeof v === "string" && (KINDS as string[]).includes(v);

export type TreeKind = { kind: ProductKind; label: string; count: number; types: { id: string; name: string; count: number }[] };

export async function assetTree(user: ScopedUser): Promise<TreeKind[]> {
  const scope = assetWhereFor(user, "view");
  if (!scope) return [];
  // groupBy cannot group on a relation's column, so count per product and fold up.
  const [byProduct, products, types] = await Promise.all([
    db.asset.groupBy({ by: ["productId"], where: scope, _count: { _all: true } }),
    db.product.findMany({ select: { id: true, productTypeId: true } }),
    db.productType.findMany({ where: { isActive: true }, orderBy: [{ sortOrder: "asc" }, { name: "asc" }], select: { id: true, name: true, kind: true } }),
  ]);
  const typeOf = new Map(products.map((p) => [p.id, p.productTypeId]));
  const perType = new Map<string, number>();
  for (const row of byProduct) {
    const t = typeOf.get(row.productId);
    if (t) perType.set(t, (perType.get(t) ?? 0) + row._count._all);
  }
  return KINDS.map((kind) => {
    const list = types.filter((t) => t.kind === kind).map((t) => ({ id: t.id, name: t.name, count: perType.get(t.id) ?? 0 }));
    return { kind, label: KIND_LABEL[kind], count: list.reduce((n, t) => n + t.count, 0), types: list };
  });
}

const KIND_ICON: Record<ProductKind, string> = { IT: "laptop", NON_IT: "package", COMPONENT: "cpu" };

/** A product type's icon, guessed from its name (types have no icon of their own). */
export function typeIcon(name: string): string {
  const n = name.toLowerCase();
  const guesses: [RegExp, string][] = [
    [/laptop|notebook/, "laptop"],
    [/phone|mobile|tablet/, "smartphone"],
    [/printer|scanner/, "printer"],
    [/server/, "server"],
    [/router|switch|network|firewall|access point/, "router"],
    [/disk|drive|storage/, "hard-drive"],
    [/memory|processor|cpu|card/, "cpu"],
    [/desktop|monitor|screen|display|workstation/, "monitor"],
  ];
  return guesses.find(([re]) => re.test(n))?.[1] ?? "box";
}

/**
 * The tree's nodes: all assets, each kind with its product types, the groups, then the other
 * asset pages. `href` builds a list link for a kind and type; the current node follows the
 * chosen kind, type or group, and the kind holding the current type starts unfolded.
 */
export function assetTreeNodes({
  tree,
  groups,
  kind,
  type,
  group,
  href,
  groupHref,
}: {
  tree: TreeKind[];
  groups: { id: string; name: string; count: number }[];
  kind: ProductKind | null;
  type: string;
  group: string;
  href: (kind: ProductKind | null, type: string | null) => string;
  groupHref: (group: string) => string;
}): TreeNode[] {
  const all = tree.reduce((n, k) => n + k.count, 0);
  return [
    { key: "all", label: "All assets", href: href(null, null), count: all, icon: "all", current: !kind && !type && !group },
    ...tree.map((k) => {
      const holdsType = Boolean(type) && k.types.some((t) => t.id === type);
      return {
        key: `kind-${k.kind}`,
        label: k.label,
        href: href(k.kind, null),
        count: k.count,
        icon: KIND_ICON[k.kind],
        current: !type && !group && kind === k.kind,
        open: holdsType || (!group && kind === k.kind),
        children: k.types.map((t) => ({ key: t.id, label: t.name, href: href(k.kind, t.id), count: t.count, icon: typeIcon(t.name), current: type === t.id })),
      };
    }),
    {
      key: "groups",
      label: "Groups",
      href: "/assets/groups",
      icon: "folder",
      // Open, so the group links are always on the page.
      open: true,
      children: groups.map((g) => ({ key: g.id, label: g.name, href: groupHref(g.id), count: g.count, icon: "layers", current: group === g.id })),
    },
    { key: "audits", label: "Physical audits", href: "/assets/audits", icon: "clipboard" },
    { key: "consumables", label: "Consumables", href: "/assets/consumables", icon: "package" },
    { key: "replenishment", label: "Replenishment", href: "/assets/replenishment", icon: "truck" },
    { key: "acknowledgements", label: "Acknowledgements", href: "/assets/acknowledgements", icon: "checklist" },
    { key: "allocation", label: "Allocation", href: "/assets/allocation", icon: "users" },
    { key: "software", label: "Software and licences", href: "/assets/software", icon: "key" },
  ];
}
