import Link from "next/link";
import { notFound } from "next/navigation";
import { ListScreen, ModuleIcon, Paging, RecordCell, ViewSelector } from "@/components/screens";
import { ToolbarSearch } from "@/components/screens-client";
import { Table } from "@/components/ui";
import { requireUser } from "@/lib/auth/session";
import { loadPortalProfile } from "@/lib/portal";
import { getSetting } from "@/lib/settings";
import { searchSolutions, solutionRef } from "@/lib/solutions/service";
import { loadTopicTree } from "@/lib/solutions/topics";
import { formatDateTime } from "@/lib/time";
import { pageNumber } from "@/lib/record-number";

const PAGE_SIZE = 25;

/** The requester's knowledge base: published public articles only, in the console's list layout. */
export default async function PortalSolutions({ searchParams }: PageProps<"/portal/solutions">) {
  const user = await requireUser();
  const solPrefix = (await getSetting("solutions")).prefix;
  if (!(await getSetting("solutions")).portalSearch) notFound();
  const sp = await searchParams;
  const q = typeof sp.q === "string" ? sp.q : "";
  const page = pageNumber(sp.page);
  const [profile, tree] = await Promise.all([loadPortalProfile(user.id), loadTopicTree()]);
  const { hits, total } = await searchSolutions({ q, publicOnly: true, viewerGroupIds: profile.userGroupIds, limit: PAGE_SIZE, offset: (page - 1) * PAGE_SIZE });
  const topicName = new Map(tree.map((t) => [t.id, t.name]));

  return (
    <ListScreen
      selector={<ViewSelector title="Solutions" label="Solution views" />}
      filter={<ToolbarSearch label="Search solutions" value={q} />}
      paging={<Paging total={total} page={page} size={PAGE_SIZE} hrefFor={(n) => `/portal/solutions?${q ? `q=${encodeURIComponent(q)}&` : ""}page=${n}`} />}
      below={
        hits.length === 0 ? (
          <p className="text-[0.8667rem] text-sd-muted">
            Nothing found. You can{" "}
            <Link href="/portal/catalog" className="text-indigo-700 underline">
              raise a request
            </Link>{" "}
            instead.
          </p>
        ) : null
      }
    >
      <Table flush head={["Solution"]} empty="No articles match.">
        {hits.map((h) => (
          <tr key={h.id}>
            <td className="px-4 py-3 md:px-6">
              <RecordCell
                icon={<ModuleIcon module="solution" decorative />}
                reference={solutionRef(h.number, solPrefix)}
                title={h.title}
                href={`/portal/solutions/${h.number}`}
                meta={[
                  { label: "Topic", value: (h.topicId ? topicName.get(h.topicId) : null) ?? "—" },
                  { label: "Updated", value: formatDateTime(h.updatedAt) },
                ]}
              />
              {h.snippet ? <p className="mt-1 line-clamp-2 text-[0.8667rem] text-sd-label">{h.snippet}</p> : null}
            </td>
          </tr>
        ))}
      </Table>
    </ListScreen>
  );
}
