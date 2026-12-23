import Link from "next/link";
import { SearchModuleSelect } from "@/components/header-tools";
import { Card, PageHeader } from "@/components/ui";
import { requireUser } from "@/lib/auth/session";
import { searchEverything, type SearchGroup } from "@/lib/search";
import { filterStart, SEARCH_FILTERS, SEARCH_HELP } from "@/lib/search-hints";
import { chosenSearchModule, searchModuleLabel, searchModulesFor } from "@/lib/search-modules";

/** How many hits a module shows when it is searched alone, and when every module is. */
const ONE_MODULE = 25;
const EVERY_MODULE = 6;

/** The links to the module's own list with the same search: one, or one per kind. */
function ListLinks({ group }: { group: SearchGroup }) {
  const links = group.listLinks ?? (group.listHref ? [{ label: "", href: group.listHref }] : []);
  const name = group.label.toLowerCase();
  if (!links.length) return group.more ? <p className="mt-2 text-xs text-slate-500">More match; add words to narrow it down.</p> : null;
  if (links.length === 1 && !links[0].label)
    return (
      <Link href={links[0].href} className="mt-2 inline-block text-xs text-indigo-700 hover:underline">
        {group.more ? `Show all ${name}` : `Open these in the ${name} list`}
      </Link>
    );
  return (
    <p className="mt-2 flex flex-wrap gap-x-3 gap-y-1 text-xs text-slate-600">
      <span>{group.more ? "More match. Show all in:" : "Open these in:"}</span>
      {links.map((l) => (
        <Link key={l.href} href={l.href} className="text-indigo-700 hover:underline">
          {l.label}
        </Link>
      ))}
    </p>
  );
}

export default async function SearchPage({ searchParams }: PageProps<"/search">) {
  const user = await requireUser();
  const sp = await searchParams;
  const q = typeof sp.q === "string" ? sp.q.trim().slice(0, 200) : "";
  // Phase 405: one module when the address names one the person may search; any other value means every module.
  const modules = searchModulesFor(user.grants);
  const only = chosenSearchModule(user.grants, sp.in);
  const found = q ? await searchEverything(user, q, only ? ONE_MODULE : EVERY_MODULE, only ? { module: only } : {}) : null;
  const groups = found?.groups ?? [];
  const everywhere = `/search?q=${encodeURIComponent(q)}`;

  return (
    <div className="space-y-5">
      <PageHeader
        title="Search"
        description="Requests and archived requests, problems, changes, releases, solutions, assets, consumables, software, CIs, contracts, purchase orders, maintenance, projects and people you can see."
      />
      <form action="/search" method="get" role="search" className="flex max-w-2xl flex-wrap gap-2">
        <label htmlFor="search-page-q" className="sr-only">
          Search for
        </label>
        <input
          id="search-page-q"
          name="q"
          type="search"
          defaultValue={q}
          placeholder="Words, a reference such as INC-42, or a filter such as status: open"
          maxLength={200}
          className="min-w-0 flex-1 basis-64 rounded-md border border-slate-300 px-3 py-2 text-sm"
        />
        {/* After the words in the form, so an address reads q first. Phones have no header box: this is their module picker. */}
        <SearchModuleSelect key={only} modules={modules} value={only} className="rounded-md border border-slate-300 bg-white px-2 py-2 text-sm" />
        <button className="rounded-md bg-indigo-600 px-4 py-2 text-sm font-medium text-white hover:bg-indigo-700">Search</button>
      </form>
      {/* Help that stays open while the person types: a disclosure, not one of the console's drop-down menus. */}
      <details data-search-help className="max-w-2xl text-sm">
        <summary className="cursor-pointer text-indigo-700 hover:underline">Narrow down your search</summary>
        <div className="mt-2 space-y-2 rounded-md border border-slate-200 bg-white p-3 text-slate-700">
          {SEARCH_HELP.map((line) => (
            <p key={line}>{line}</p>
          ))}
          <ul className="grid gap-x-6 gap-y-1 sm:grid-cols-2">
            {SEARCH_FILTERS.map((f) => (
              <li key={f.key}>
                <code className="rounded bg-slate-100 px-1 py-0.5 text-[0.8rem]">{filterStart(f).trim()}</code> <span className="text-slate-500">{f.value}</span>
              </li>
            ))}
          </ul>
        </div>
      </details>
      {found?.parsed.applied.length && !found.parsed.errors.length ? (
        <ul aria-label="Filters applied" className="flex flex-wrap gap-2 text-[0.8rem]">
          {found.parsed.applied.map((label) => (
            <li key={label} className="rounded-full border border-indigo-300 bg-indigo-50 px-3 py-0.5 text-indigo-800">
              {label}
            </li>
          ))}
        </ul>
      ) : null}
      {found?.parsed.errors.length ? (
        <div role="alert" className="max-w-2xl rounded-md border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900">
          <p className="font-medium">Nothing was searched: a filter could not be read.</p>
          <ul className="mt-1 list-disc pl-5">
            {found.parsed.errors.map((e) => (
              <li key={e}>{e}</li>
            ))}
          </ul>
        </div>
      ) : found?.filtersUnused && only ? (
        <p className="max-w-2xl text-sm text-slate-700">
          Field filters narrow requests only, so nothing was searched in {searchModuleLabel(only).toLowerCase()}.{" "}
          <Link href={`${everywhere}&in=requests`} className="text-indigo-700 hover:underline">
            Search requests
          </Link>
        </p>
      ) : !q ? null : groups.length === 0 ? (
        <p className="text-sm text-slate-600">
          Nothing found for &ldquo;{q}&rdquo;{only ? ` in ${searchModuleLabel(only).toLowerCase()}` : ""}.{" "}
          {only ? (
            <Link href={everywhere} className="text-indigo-700 hover:underline">
              Search every module
            </Link>
          ) : null}
        </p>
      ) : (
        <div className={only ? "max-w-3xl" : "grid gap-4 md:grid-cols-2"}>
          {groups.map((g) => (
            <Card key={g.key} className="min-w-0 p-4">
              <h2 className="mb-2 font-semibold">{g.label}</h2>
              <ul className="space-y-1.5 text-sm">
                {g.hits.map((h) => (
                  <li key={h.href} className="flex min-w-0 items-baseline gap-2 max-sm:flex-wrap max-sm:gap-y-0 max-sm:py-1">
                    <span className="shrink-0 text-xs text-slate-500">{h.ref}</span>
                    <Link href={h.href} className="min-w-0 truncate text-indigo-700 hover:underline max-sm:whitespace-normal">
                      {h.title}
                    </Link>
                    {h.meta ? <span className="shrink-0 text-xs text-slate-500">{h.meta}</span> : null}
                  </li>
                ))}
              </ul>
              <ListLinks group={g} />
            </Card>
          ))}
        </div>
      )}
    </div>
  );
}
