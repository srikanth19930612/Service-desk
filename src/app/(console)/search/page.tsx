import Link from "next/link";
import { Card, PageHeader } from "@/components/ui";
import { requireUser } from "@/lib/auth/session";
import { globalSearch } from "@/lib/search";

export default async function SearchPage({ searchParams }: PageProps<"/search">) {
  const user = await requireUser();
  const sp = await searchParams;
  const q = typeof sp.q === "string" ? sp.q.trim().slice(0, 200) : "";
  const groups = q ? await globalSearch(user, q) : [];

  return (
    <div className="space-y-5">
      <PageHeader title="Search" description="Requests, problems, changes, releases, solutions, assets, CIs, contracts, purchase orders, projects and people you can see." />
      <form action="/search" method="get" role="search" className="flex max-w-xl gap-2">
        <label htmlFor="search-page-q" className="sr-only">
          Search for
        </label>
        <input
          id="search-page-q"
          name="q"
          type="search"
          defaultValue={q}
          placeholder="Words, or a reference such as INC-42"
          maxLength={200}
          className="min-w-0 flex-1 rounded-md border border-slate-300 px-3 py-2 text-sm"
        />
        <button className="rounded-md bg-indigo-600 px-4 py-2 text-sm font-medium text-white hover:bg-indigo-700">Search</button>
      </form>
      {!q ? null : groups.length === 0 ? (
        <p className="text-sm text-slate-600">Nothing found for &ldquo;{q}&rdquo;.</p>
      ) : (
        <div className="grid gap-4 md:grid-cols-2">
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
              {g.more ? (
                g.listHref ? (
                  <Link href={g.listHref} className="mt-2 inline-block text-xs text-indigo-700 hover:underline">
                    Show all {g.label.toLowerCase()}
                  </Link>
                ) : (
                  <p className="mt-2 text-xs text-slate-500">More match; add words to narrow it down.</p>
                )
              ) : null}
            </Card>
          ))}
        </div>
      )}
    </div>
  );
}
