import Link from "next/link";
import { moneyFormatter } from "@/lib/money";
import { ChevronRight } from "lucide-react";
import { ListScreen, ModuleIcon, RecordCell, TreeScreen, ViewSelector } from "@/components/screens";
import { ToolbarSearch } from "@/components/screens-client";
import { TreeIcon, TreePanel, type TreeNode } from "@/components/tree-panel";
import { cx, rowTitleLink } from "@/components/ui";
import { requireUser } from "@/lib/auth/session";
import { isCategoryIcon } from "@/lib/category-icons";
import { loadPortalProfile, visibleTemplates } from "@/lib/portal";
import { catalogGroupLabel, catalogGroups, catalogMatches, INCIDENTS_NODE, type CatalogGroup } from "@/lib/portal-catalog-view";
import { catalogViewFor } from "@/lib/portal-catalog-view-store";
import { getSetting } from "@/lib/settings";
import { CatalogViewSwitch } from "./view-switch";

type Template = Awaited<ReturnType<typeof visibleTemplates>>[number];

/** A group's icon in the tree and on its panel: the ticket for the uncategorised incidents, the category's own, else a folder. */
const groupIcon = (g: CatalogGroup<Template>) => (g.key === INCIDENTS_NODE ? "ticket" : g.icon && isCategoryIcon(g.icon) ? g.icon : "folder");

export default async function CatalogPage({ searchParams }: PageProps<"/portal/catalog">) {
  const money = await moneyFormatter();
  const user = await requireUser();
  const sp = await searchParams;
  const rawQ = typeof sp.q === "string" ? sp.q.trim() : "";
  const [portal, templates, view] = await Promise.all([getSetting("portal"), visibleTemplates(await loadPortalProfile(user.id)), catalogViewFor(user.id)]);

  // The tree is built from the templates this requester may use, so it never shows a category
  // they would find empty.
  const groups = catalogGroups(templates);
  const branches: TreeNode[] = groups.map((g) => ({ key: g.key, label: g.label, href: `/portal/catalog?category=${encodeURIComponent(g.key)}`, icon: groupIcon(g), count: g.templates.length }));
  // A category that is not in this requester's tree shows all services.
  const asked = typeof sp.category === "string" ? sp.category : "";
  const category = branches.some((n) => n.key === asked) ? asked : "";
  const nodes: TreeNode[] = [
    { key: "all", label: "All services", href: "/portal/catalog", icon: "all", count: templates.length, current: !category },
    ...branches.map((n) => ({ ...n, current: n.key === category })),
  ];
  const currentLabel = nodes.find((n) => n.current)?.label ?? "All services";

  // Phase 362: one set of templates for every layout. `templates` is what this requester may use;
  // `matches` narrows it to the category and search they are on; the layouts below only draw it
  // (the panels are the same templates, grouped as the tree groups them).
  const matches = catalogMatches(templates, category, rawQ);
  const panels = catalogGroups(matches);
  const description = groups.find((g) => g.key === category)?.description;
  const showCategory = !category || Boolean(rawQ);
  const n = matches.length;
  const kindIcon = (t: Template) => <ModuleIcon module={t.kind === "INCIDENT" ? "incident" : "service"} />;
  const formHref = (t: Template) => `/portal/new/${t.id}`;
  /** A template's cost as every layout words it; nothing unless the portal shows costs and the template has one. */
  const costOf = (t: Template) => (portal.showCosts && t.cost ? `${money(t.cost)}${t.costNote ? ` · ${t.costNote}` : ""}` : null);
  const costLine = (t: Template, className: string) => {
    const cost = costOf(t);
    return cost ? (
      <p className={className}>
        <span className="text-sd-muted">
          Cost<span className="sr-only"> :</span>{" "}
        </span>
        {cost}
      </p>
    ) : null;
  };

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
        right={<CatalogViewSwitch current={view} />}
        paging={
          <span className="text-[0.8rem] text-sd-muted">
            {n} service{n === 1 ? "" : "s"}
          </span>
        }
      >
        {description ? <p className="border-b border-sd-border px-4 py-2.5 text-[0.8rem] text-sd-muted md:px-6">{description}</p> : null}
        {!n ? (
          <p className="px-4 py-8 text-center text-[0.8667rem] text-sd-muted md:px-6">No services match your search.</p>
        ) : view === "panel" ? (
          // Panel: each group of the tree a panel holding its templates.
          <div data-catalog-view="panel" className={cx("grid items-start gap-4 p-4 md:p-6", panels.length > 1 && "lg:grid-cols-2")}>
            {panels.map((g) => (
              <section key={g.key} aria-labelledby={`catalog-panel-${g.key}`} className="min-w-0 rounded-xl border border-sd-border">
                <h2 id={`catalog-panel-${g.key}`} className="flex items-center gap-2 border-b border-sd-border px-4 py-2.5 text-[0.9375rem] font-bold text-sd-title">
                  <TreeIcon name={groupIcon(g)} className="h-4 w-4 shrink-0 text-slate-500" />
                  <span className="min-w-0 flex-1 truncate">{g.label}</span>
                  <span className="shrink-0 text-[0.75rem] font-normal tabular-nums text-sd-muted">
                    {g.templates.length}
                    <span className="sr-only"> service{g.templates.length === 1 ? "" : "s"}</span>
                  </span>
                </h2>
                {!category && g.description ? <p className="border-b border-sd-border px-4 py-2 text-[0.8rem] text-sd-muted">{g.description}</p> : null}
                <ul>
                  {g.templates.map((t) => (
                    <li key={t.id} className="flex items-start gap-2 border-b border-sd-border px-4 py-2.5 last:border-b-0">
                      <span className="mt-px flex shrink-0">{kindIcon(t)}</span>
                      <div className="min-w-0 flex-1">
                        <Link href={formHref(t)} className={rowTitleLink}>
                          {t.name}
                        </Link>
                        {t.description ? <p className="mt-0.5 line-clamp-2 text-[0.8rem] text-sd-muted">{t.description}</p> : null}
                        {costLine(t, "mt-0.5 text-[0.8125rem]")}
                      </div>
                    </li>
                  ))}
                </ul>
              </section>
            ))}
          </div>
        ) : view === "card" ? (
          // Card: one card per template; the name is the card's one link and covers the whole card.
          <ul data-catalog-view="card" className="grid gap-3 p-4 sm:grid-cols-2 md:p-6 xl:grid-cols-3">
            {matches.map((t) => (
              <li key={t.id} className="relative flex min-w-0 flex-col gap-1.5 rounded-xl border border-sd-border p-4 hover:border-indigo-300 has-[a:focus-visible]:border-indigo-500">
                <ModuleIcon module={t.kind === "INCIDENT" ? "incident" : "service"} size="lg" decorative={false} />
                <Link href={formHref(t)} className={cx(rowTitleLink, "mt-1 break-words after:absolute after:inset-0 after:rounded-xl")}>
                  {t.name}
                </Link>
                {showCategory ? (
                  <p className="text-[0.75rem] text-sd-muted">
                    <span className="sr-only">Category : </span>
                    {catalogGroupLabel(t)}
                  </p>
                ) : null}
                {t.description ? <p className="line-clamp-3 text-[0.8rem] text-sd-muted">{t.description}</p> : null}
                {costLine(t, "mt-auto pt-1 text-[0.8125rem]")}
              </li>
            ))}
          </ul>
        ) : (
          // List: the rows the catalog always had.
          <ul data-catalog-view="list">
            {matches.map((t) => (
              <li key={t.id} className="flex items-start gap-3 border-b border-sd-border px-4 py-3 md:px-6">
                <div className="min-w-0 flex-1">
                  <RecordCell
                    icon={kindIcon(t)}
                    reference=""
                    title={t.name}
                    href={formHref(t)}
                    meta={[...(showCategory ? [{ label: "Category", value: catalogGroupLabel(t) }] : []), ...(costOf(t) ? [{ label: "Cost", value: costOf(t) }] : [])]}
                  />
                  {t.description ? <p className="mt-1 line-clamp-2 text-[0.8rem] text-sd-muted">{t.description}</p> : null}
                </div>
                <ChevronRight className="mt-1 h-4 w-4 shrink-0 text-slate-400" aria-hidden />
              </li>
            ))}
          </ul>
        )}
      </ListScreen>
    </TreeScreen>
  );
}
