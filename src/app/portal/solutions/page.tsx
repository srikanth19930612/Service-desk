import Link from "next/link";
import { notFound } from "next/navigation";
import { PageHeader } from "@/components/ui";
import { requireUser } from "@/lib/auth/session";
import { loadPortalProfile } from "@/lib/portal";
import { getSetting } from "@/lib/settings";
import { searchSolutions } from "@/lib/solutions/service";

export default async function PortalSolutions({ searchParams }: PageProps<"/portal/solutions">) {
  const user = await requireUser();
  if (!(await getSetting("solutions")).portalSearch) notFound();
  const sp = await searchParams;
  const q = typeof sp.q === "string" ? sp.q : "";
  const profile = await loadPortalProfile(user.id);
  const { hits, total } = await searchSolutions({ q, publicOnly: true, limit: 30, viewerGroupIds: profile.userGroupIds });

  return (
    <div className="max-w-3xl">
      <PageHeader title="Knowledge base" description="Answers to common questions and step-by-step fixes." />
      <form className="mb-6 flex gap-2">
        <input name="q" defaultValue={q} placeholder="Describe your problem, e.g. VPN will not connect" aria-label="Search articles" className="flex-1 rounded-md border border-slate-300 px-3 py-2 text-sm" />
        <button className="rounded-md bg-indigo-600 px-4 py-2 text-sm font-semibold text-white">Search</button>
      </form>
      <p className="mb-2 text-sm text-slate-500">{q ? `${total} article${total === 1 ? "" : "s"} found` : "Latest articles"}</p>
      {hits.length === 0 ? (
        <p className="text-sm text-slate-500">
          Nothing found. You can{" "}
          <Link href="/portal/catalog" className="text-indigo-700 underline">
            raise a request
          </Link>{" "}
          instead.
        </p>
      ) : (
        <ul className="divide-y divide-slate-100 rounded-lg border border-slate-200 bg-white">
          {hits.map((h) => (
            <li key={h.id} className="px-4 py-3">
              <Link href={`/portal/solutions/${h.number}`} className="font-medium text-indigo-700 hover:underline">
                {h.title}
              </Link>
              <p className="mt-1 line-clamp-2 text-sm text-slate-600">{h.snippet}</p>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
