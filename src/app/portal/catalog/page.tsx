import { moneyFormatter } from "@/lib/money";
import { ChevronRight } from "lucide-react";
import { ListScreen, ModuleIcon, RecordCell, TreeScreen, ViewSelector } from "@/components/screens";
import { ToolbarSearch } from "@/components/screens-client";
import { TreePanel, type TreeNode } from "@/components/tree-panel";
import { requireUser } from "@/lib/auth/session";
import { isCategoryIcon } from "@/lib/category-icons";
import { loadPortalProfile, visibleTemplates } from "@/lib/portal";
import { getSetting } from "@/lib/settings";

type Template = Awaited<ReturnType<typeof visibleTemplates>>[number];

/** Whether a template sits under a tree node: "" is all, then the uncategorised incidents, the other uncategorised ones, or a category id. */
function inNode(t: Template, node: string) {
  if (!node) return true;
  if (node === "incidents") return !t.serviceCategory && t.kind === "INCIDENT";
  if (node === "other") return !t.serviceCategory && t.kind !== "INCIDENT";
  return t.serviceCategoryId === node;
}

/** The tree node a template is listed under, as the rows' Category shows it. */
const groupLabel = (t: Template) => t.serviceCategory?.name ?? (t.kind === "INCIDENT" ? "Report a problem" : "Other requests");

export default async function CatalogPage({ searchParams }: PageProps<"/portal/catalog">) {
  const money = await moneyFormatter();
  const user = await requireUser();
  const sp = await searchParams;
  const rawQ = typeof sp.q === "string" ? sp.q.trim() : "";
  const q = rawQ.toLowerCase();
  const [portal, templates] = await Promise.all([getSetting("portal"), visibleTemplates(await loadPortalProfile(user.id))]);

  // The tree is built from the templates this requester may use, so it never shows a category
  // they would find empty.
  const categories = new Map<string, NonNullable<Template["serviceCategory"]>>();
  for (const t of templates) if (t.serviceCategory) categories.set(t.serviceCategory.id, t.serviceCategory);
  const count = (node: string) => templates.filter((t) => inNode(t, node)).length;
  const incidents = count("incidents");
  const other = count("other");
  const branches: TreeNode[] = [
    ...(incidents > 0 ? [{ key: "incidents", label: "Report a problem", href: "/portal/catalog?category=incidents", icon: "ticket", count: incidents }] : []),
    ...[...categories.values()]
      .sort((a, b) => a.sortOrder - b.sortOrder || a.name.localeCompare(b.name))
      .map((c) => ({ key: c.id, label: c.name, href: `/portal/catalog?category=${encodeURIComponent(c.id)}`, icon: isCategoryIcon(c.icon) ? c.icon : "folder", count: count(c.id) })),
    ...(other > 0 ? [{ key: "other", label: "Other requests", href: "/portal/catalog?category=other", icon: "folder", count: other }] : []),
  ];
  // A category that is not in this requester's tree shows all services.
  const asked = typeof sp.category === "string" ? sp.category : "";
  const category = branches.some((n) => n.key === asked) ? asked : "";
  const nodes: TreeNode[] = [
    { key: "all", label: "All services", href: "/portal/catalog", icon: "all", count: templates.length, current: !category },
    ...branches.map((n) => ({ ...n, current: n.key === category })),
  ];
  const currentLabel = nodes.find((n) => n.current)?.label ?? "All services";
  const description = categories.get(category)?.description?.trim();

  const matches = templates.filter((t) => inNode(t, category) && (!q || `${t.name} ${t.description ?? ""} ${t.serviceCategory?.name ?? ""}`.toLowerCase().includes(q)));
  const showCategory = !category || Boolean(rawQ);
  const n = matches.length;

  return (
    <TreeScreen
      tree={<TreePanel label="Service categories" title="Service catalog" searchLabel="Search categories" phoneSummary="Browse by category" currentStyle="bar" nodes={nodes} />}
    >
      <ListScreen
        embedded
        selector={
          <ViewSelector
            title={rawQ ? `Results for “${rawQ}”` : currentLabel}
            label="Catalog"
            crumbs={[
              { label: "Home", href: "/portal" },
              { label: "Service catalog", href: "/portal/catalog" },
            ]}
          />
        }
        filter={<ToolbarSearch label="Search services" value={rawQ} keep={{ category }} />}
        paging={
          <span className="text-[0.8rem] text-sd-muted">
            {n} service{n === 1 ? "" : "s"}
          </span>
        }
      >
        {description ? <p className="border-b border-sd-border px-4 py-2.5 text-[0.8rem] text-sd-muted md:px-6">{description}</p> : null}
        {n ? (
          <ul>
            {matches.map((t) => (
              <li key={t.id} className="flex items-start gap-3 border-b border-sd-border px-4 py-3 md:px-6">
                <div className="min-w-0 flex-1">
                  <RecordCell
                    icon={<ModuleIcon module={t.kind === "INCIDENT" ? "incident" : "service"} />}
                    reference=""
                    title={t.name}
                    href={`/portal/new/${t.id}`}
                    meta={[
                      ...(showCategory ? [{ label: "Category", value: groupLabel(t) }] : []),
                      ...(portal.showCosts && t.cost ? [{ label: "Cost", value: `${money(t.cost)}${t.costNote ? ` · ${t.costNote}` : ""}` }] : []),
                    ]}
                  />
                  {t.description ? <p className="mt-1 line-clamp-2 text-[0.8rem] text-sd-muted">{t.description}</p> : null}
                </div>
                <ChevronRight className="mt-1 h-4 w-4 shrink-0 text-slate-400" aria-hidden />
              </li>
            ))}
          </ul>
        ) : (
          <p className="px-4 py-8 text-center text-[0.8667rem] text-sd-muted md:px-6">No services match your search.</p>
        )}
      </ListScreen>
    </TreeScreen>
  );
}
