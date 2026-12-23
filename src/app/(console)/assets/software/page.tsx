import Link from "next/link";
import { redirect } from "next/navigation";
import { Badge, ButtonLink, PageHeader, Table, Td } from "@/components/ui";
import { complianceReport, maskKey } from "@/lib/assets/software";
import { can, requireUser } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { daysAgo, formatDateTime } from "@/lib/time";
import { COMPLIANCE_LABEL, expiringWindow, softwareFilterOf, softwareHref, softwareNameMatches } from "@/lib/assets/software-filter";
import { FilterChips } from "@/components/filter-chips";

const STATUS = {
  OK: { label: "In order", color: "#16a34a" },
  SPARE: { label: "Spare seats", color: "#2563eb" },
  UNDER_LICENSED: { label: "More installs than seats", color: "#dc2626" },
  NO_LICENCE: { label: "Installed without a licence", color: "#dc2626" },
  PROHIBITED_INSTALLED: { label: "Not-allowed software installed", color: "#dc2626" },
} as const;

export default async function SoftwarePage({ searchParams }: PageProps<"/assets/software">) {
  const user = await requireUser();
  if (!can(user, "assets", "view")) redirect("/forbidden");
  const soon = daysAgo(-30);
  // Phase 373: the Software dashboard's links narrow the titles by compliance and category, and
  // the licences to those expiring.
  const filter = softwareFilterOf(await searchParams);
  const [all, licenses, inCategory, category] = await Promise.all([
    complianceReport(),
    db.softwareLicense.findMany({
      // Phase 405: the search's words are looked for in the licence's name and its title's, never in the key.
      where: {
        AND: [
          filter.licences === "expiring" ? { expiresAt: expiringWindow(new Date()) } : {},
          filter.q ? { OR: [{ name: { contains: filter.q, mode: "insensitive" } }, { software: { name: { contains: filter.q, mode: "insensitive" } } }] } : {},
        ],
      },
      orderBy: [{ expiresAt: { sort: "asc", nulls: "last" } }, { name: "asc" }],
      include: { software: { select: { name: true } }, _count: { select: { allocations: true } } },
      take: 500,
    }),
    filter.category
      ? db.software.findMany({ where: { categoryId: filter.category === "none" ? null : filter.category }, select: { id: true } }).then((r) => new Set(r.map((x) => x.id)))
      : null,
    filter.category && filter.category !== "none" ? db.softwareCategory.findUnique({ where: { id: filter.category }, select: { name: true } }) : null,
  ]);
  const rows = all.filter((r) => (!filter.compliance || r.status === filter.compliance) && (!inCategory || inCategory.has(r.id)) && softwareNameMatches(r.name, filter.q));
  const chips = [
    filter.q ? { what: "search", label: `Name has: ${filter.q}`, clearHref: softwareHref({ ...filter, q: "" }) } : null,
    filter.compliance ? { what: "compliance", label: `Compliance: ${COMPLIANCE_LABEL[filter.compliance]}`, clearHref: softwareHref({ ...filter, compliance: "" }) } : null,
    filter.category ? { what: "category", label: `Category: ${filter.category === "none" ? "No category" : (category?.name ?? "Removed category")}`, clearHref: softwareHref({ ...filter, category: "" }) } : null,
    filter.licences ? { what: "licence", label: "Licences expiring in 30 days", clearHref: softwareHref({ ...filter, licences: "" }) } : null,
  ].filter((c) => c !== null);
  const now = daysAgo(0);

  return (
    <div className="space-y-6">
      <PageHeader back={{ href: "/assets", label: "Assets" }}
        title="Software and licences"
        description="Seats bought against seats given out and installations recorded. Expired licences do not count."
        actions={
          <>
            {can(user, "admin.assets", "manage") ? (
              <ButtonLink href="/admin/lookups/software" variant="secondary">
                Software titles
              </ButtonLink>
            ) : null}
            {can(user, "assets", "edit") ? <ButtonLink href="/assets/software/licenses/new">New licence</ButtonLink> : null}
          </>
        }
      />
      <FilterChips chips={chips} />
      <section>
        <h2 className="mb-2 font-semibold">Compliance</h2>
        <Table head={["Software", "Seats bought", "Seats given", "Installed", "Status"]} empty={filter.compliance || filter.category || filter.q ? "No software titles match." : "No software titles yet."}>
          {rows.map((r) => (
            <tr key={r.id}>
              <Td>{r.name}</Td>
              <Td className="tabular-nums">{r.type !== "LICENSED" ? "—" : r.seats === null ? "Unlimited" : r.seats}</Td>
              <Td className="tabular-nums">{r.allocated}</Td>
              <Td className="tabular-nums">
                {r.installed}
                {r.covered ? <span className="text-xs text-slate-500"> ({r.covered} by downgrade rights)</span> : null}
              </Td>
              <Td>
                <Badge color={STATUS[r.status].color}>{STATUS[r.status].label}</Badge>
              </Td>
            </tr>
          ))}
        </Table>
      </section>
      <section>
        <h2 className="mb-2 font-semibold">Licences</h2>
        <Table head={["Licence", "Software", "Type", "Seats", "Key", "Expires"]} empty={filter.q ? "No licences match." : filter.licences ? "No licences expire in the next 30 days." : "No licences yet."}>
          {licenses.map((l) => (
            <tr key={l.id}>
              <Td>
                <Link href={`/assets/software/licenses/${l.id}`} className="font-medium text-indigo-700 hover:underline">
                  {l.name}
                </Link>
              </Td>
              <Td>{l.software.name}</Td>
              <Td>{l.licenseType.replace("_", " ").toLowerCase()}</Td>
              <Td className="tabular-nums">
                {l._count.allocations} / {l.seats ?? "∞"}
              </Td>
              <Td className="font-mono text-xs">{maskKey(l.licenseKey) ?? "—"}</Td>
              <Td className={l.expiresAt && l.expiresAt < now ? "text-red-700" : l.expiresAt && l.expiresAt < soon ? "text-amber-700" : ""}>
                {l.expiresAt ? formatDateTime(l.expiresAt).split(",")[0] : "Never"}
                {l.expiresAt && l.expiresAt < now ? " (expired)" : l.expiresAt && l.expiresAt < soon ? " (soon)" : ""}
              </Td>
            </tr>
          ))}
        </Table>
      </section>
    </div>
  );
}
