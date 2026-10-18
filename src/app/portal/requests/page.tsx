import Link from "next/link";
import { Badge, ButtonLink, PageHeader } from "@/components/ui";
import { requireUser } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { departmentOnlyWhere, portalRequestWhere, portalStatus } from "@/lib/portal";
import { formatRef } from "@/lib/requests/ref";
import { getSetting } from "@/lib/settings";
import { formatDateTime } from "@/lib/time";

const PAGE_SIZE = 20;

export default async function MyRequestsPage({ searchParams }: PageProps<"/portal/requests">) {
  const user = await requireUser();
  const sp = await searchParams;
  const department = await departmentOnlyWhere(user.id);
  const sharedWhere = { isDeleted: false, shares: { some: { userId: user.id } } };
  const sharedCount = await db.request.count({ where: sharedWhere });
  const tab = sp.tab === "closed" ? "closed" : sp.tab === "department" && department ? "department" : sp.tab === "shared" && sharedCount ? "shared" : "open";
  const page = Math.max(1, Number(sp.page) || 1);
  // Department requests are read-only for everyone but their requester (see the detail page).
  const where =
    tab === "department" && department
      ? department
      : tab === "shared"
        ? sharedWhere
        : { AND: [portalRequestWhere(user.id), { status: { statusType: tab === "open" ? ("IN_PROGRESS" as const) : ("COMPLETED" as const) } }] };
  const [settings, total, requests] = await Promise.all([
    getSetting("requests"),
    db.request.count({ where }),
    db.request.findMany({
      where,
      orderBy: { lastActivityAt: "desc" },
      skip: (page - 1) * PAGE_SIZE,
      take: PAGE_SIZE,
      include: { status: true, technician: { select: { name: true } }, requester: { select: { name: true } } },
    }),
  ]);
  const pages = Math.max(1, Math.ceil(total / PAGE_SIZE));

  return (
    <div>
      <PageHeader title="My requests" actions={<ButtonLink href="/portal/catalog">Raise a request</ButtonLink>} />
      <nav className="mb-4 flex gap-1 text-sm" aria-label="Request filter">
        {(["open", "closed", ...(department ? ["department"] : []), ...(sharedCount ? ["shared"] : [])] as const).map((t) => (
          <Link
            key={t}
            href={`/portal/requests?tab=${t}`}
            className={`rounded-md px-3 py-1.5 ${t === tab ? "bg-indigo-50 font-medium text-indigo-700" : "text-slate-600 hover:bg-slate-100"}`}
          >
            {t === "open" ? "Open" : t === "closed" ? "Closed" : t === "shared" ? "Shared with me" : "My department"}
          </Link>
        ))}
      </nav>
      {requests.length === 0 ? (
        <p className="text-sm text-slate-500">{tab === "open" ? "You have no open requests." : tab === "closed" ? "No closed requests yet." : tab === "shared" ? "Nothing is shared with you." : "No other requests from your department."}</p>
      ) : (
        <ul className="divide-y divide-slate-100 rounded-lg border border-slate-200 bg-white">
          {requests.map((r) => (
            <li key={r.id} className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 text-sm">
              <div className="min-w-0">
                <Link href={`/portal/requests/${r.number}`} className="font-medium text-indigo-700 hover:underline">
                  {r.subject}
                </Link>
                <div className="text-xs text-slate-500">
                  {formatRef(r, settings)} · raised {formatDateTime(r.createdAt)}
                  {tab === "department" ? ` by ${r.requester.name}` : ""}
                  {r.technician ? ` · handled by ${r.technician.name}` : ""}
                </div>
              </div>
              <Badge color={r.status.color}>{portalStatus(r.status)}</Badge>
            </li>
          ))}
        </ul>
      )}
      {pages > 1 ? (
        <div className="mt-4 flex items-center gap-3 text-sm">
          {page > 1 ? <Link href={`/portal/requests?tab=${tab}&page=${page - 1}`} className="text-indigo-700">← Previous</Link> : null}
          <span>
            Page {page} of {pages}
          </span>
          {page < pages ? <Link href={`/portal/requests?tab=${tab}&page=${page + 1}`} className="text-indigo-700">Next →</Link> : null}
        </div>
      ) : null}
    </div>
  );
}
