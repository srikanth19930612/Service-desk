import Link from "next/link";
import { redirect } from "next/navigation";
import { ListScreen, Paging, rowTitleLink, ViewSelector } from "@/components/screens";
import { Badge, Table, Td } from "@/components/ui";
import { requireUser } from "@/lib/auth/session";
import { myProjects, seesPortalProjects } from "@/lib/portal-projects";
import { pageNumber } from "@/lib/record-number";
import { formatDate } from "@/lib/time";

const PAGE_SIZE = 25;
// Planned dates are calendar days kept at UTC midnight.
const day = (d: Date | null) => (d ? formatDate(d, "UTC") : "—");

/**
 * Phase 365: the projects the signed-in requester is an active member of, newest first. Read by
 * membership on the server. A technician's projects are in the console.
 */
export default async function PortalProjects({ searchParams }: PageProps<"/portal/projects">) {
  const user = await requireUser();
  if (!seesPortalProjects(user)) redirect("/projects");
  const page = pageNumber((await searchParams).page);
  const { rows, total } = await myProjects(user, { skip: (page - 1) * PAGE_SIZE, take: PAGE_SIZE });
  return (
    <ListScreen
      selector={<ViewSelector title="My projects" label="Project views" />}
      paging={<Paging total={total} page={page} size={PAGE_SIZE} hrefFor={(n) => `/portal/projects?page=${n}`} noun="projects" />}
      below={<p className="text-[0.8rem] text-sd-muted">The projects you are a member of, to follow. The project manager adds and removes members.</p>}
    >
      <Table flush head={["Project", "Code", "Title", "Status", "Project manager", "Planned start", "Planned end", "Progress"]} empty="You are not a member of any project.">
        {rows.map((p) => (
          <tr key={p.number}>
            <Td className="whitespace-nowrap font-mono text-sd-ref">{p.reference}</Td>
            <Td className="whitespace-nowrap">{p.code || "—"}</Td>
            <Td>
              <Link href={`/portal/projects/${p.number}`} className={rowTitleLink}>
                {p.title}
              </Link>
            </Td>
            <Td>
              <Badge color={p.status.color}>{p.status.name}</Badge>
            </Td>
            <Td>{p.manager ?? "—"}</Td>
            <Td className="whitespace-nowrap">{day(p.startDate)}</Td>
            <Td className="whitespace-nowrap">{day(p.endDate)}</Td>
            <Td className="whitespace-nowrap">{p.progress}%</Td>
          </tr>
        ))}
      </Table>
    </ListScreen>
  );
}
