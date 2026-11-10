import Link from "next/link";
import { redirect } from "next/navigation";
import { Badge, ButtonLink, PageHeader, Table, Td } from "@/components/ui";
import { complianceReport, maskKey } from "@/lib/assets/software";
import { can, requireUser } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { daysAgo, formatDateTime } from "@/lib/time";

const STATUS = {
  OK: { label: "In order", color: "#16a34a" },
  SPARE: { label: "Spare seats", color: "#2563eb" },
  UNDER_LICENSED: { label: "More installs than seats", color: "#dc2626" },
  NO_LICENCE: { label: "Installed without a licence", color: "#dc2626" },
  PROHIBITED_INSTALLED: { label: "Not-allowed software installed", color: "#dc2626" },
} as const;

export default async function SoftwarePage() {
  const user = await requireUser();
  if (!can(user, "assets", "view")) redirect("/forbidden");
  const soon = daysAgo(-30);
  const [rows, licenses] = await Promise.all([
    complianceReport(),
    db.softwareLicense.findMany({
      orderBy: [{ expiresAt: { sort: "asc", nulls: "last" } }, { name: "asc" }],
      include: { software: { select: { name: true } }, _count: { select: { allocations: true } } },
      take: 500,
    }),
  ]);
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
      <section>
        <h2 className="mb-2 font-semibold">Compliance</h2>
        <Table head={["Software", "Seats bought", "Seats given", "Installed", "Status"]} empty="No software titles yet.">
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
        <Table head={["Licence", "Software", "Type", "Seats", "Key", "Expires"]} empty="No licences yet.">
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
