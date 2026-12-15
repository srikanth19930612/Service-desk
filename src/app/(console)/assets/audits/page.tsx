import Link from "next/link";
import { redirect } from "next/navigation";
import { ActionForm, FieldError } from "@/components/action-form";
import { Badge, Card, Checkbox, Field, Input, PageHeader, Select, Table, Td } from "@/components/ui";
import { assetWhereFor } from "@/lib/assets/scope";
import { can, requireUser } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { formatDateTime } from "@/lib/time";
import { startAuditAction } from "./actions";

export default async function AssetAuditsPage() {
  const user = await requireUser();
  if (!assetWhereFor(user, "view")) redirect("/forbidden");
  const [audits, sites, groups] = await Promise.all([
    db.assetAudit.findMany({
      orderBy: [{ status: "asc" }, { createdAt: "desc" }],
      take: 100,
      include: { site: { select: { name: true } }, group: { select: { name: true } }, createdBy: { select: { name: true } }, _count: { select: { items: true } } },
    }),
    db.site.findMany({ where: { isActive: true }, orderBy: { name: "asc" }, select: { id: true, name: true } }),
    db.assetGroup.findMany({ orderBy: { name: "asc" }, select: { id: true, name: true } }),
  ]);
  return (
    <div className="space-y-4">
      <PageHeader back={{ href: "/assets", label: "Assets" }} title="Physical audits" description="Check that assets are where they should be: start an audit for a site or group, scan or type each tag you find, then close it to record the rest as missing." />
      <Table head={["Audit", "Of", "Assets", "Started", "Status"]} empty="No audits yet.">
        {audits.map((a) => (
          <tr key={a.id}>
            <Td>
              <Link href={`/assets/audits/${a.id}`} className="font-medium text-indigo-700 hover:underline">
                {a.name}
              </Link>
            </Td>
            <Td>{[a.site?.name, a.group?.name].filter(Boolean).join(" · ") || "—"}</Td>
            <Td className="tabular-nums">{a._count.items}</Td>
            <Td className="whitespace-nowrap text-xs">
              {formatDateTime(a.createdAt)} · {a.createdBy?.name ?? "—"}
            </Td>
            <Td>
              {a.status === "OPEN" ? <Badge color="#d97706">Open</Badge> : <Badge color="#475569">Closed</Badge>}
              {a.status === "OPEN" && a.askHolders ? <div className="mt-1 text-xs text-slate-500">Holders are asked</div> : null}
            </Td>
          </tr>
        ))}
      </Table>
      {can(user, "assets", "edit") ? (
        <Card className="max-w-xl p-4">
          <h2 className="mb-2 font-semibold">Start an audit</h2>
          <ActionForm action={startAuditAction} submitLabel="Start audit" className="space-y-3">
            <Field label="Audit name" name="name">
              <Input name="name" maxLength={120} placeholder="e.g. Head office, October" />
              <FieldError name="name" />
            </Field>
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Site" name="siteId">
                <Select name="siteId" placeholder="— Any —" options={sites.map((s) => ({ value: s.id, label: s.name }))} />
                <FieldError name="siteId" />
              </Field>
              <Field label="Group" name="groupId">
                <Select name="groupId" placeholder="— Any —" options={groups.map((g) => ({ value: g.id, label: g.name }))} />
              </Field>
            </div>
            <Field label="Notes" name="notes">
              <Input name="notes" maxLength={2000} />
            </Field>
            {/* Phase 363: off unless ticked, so an audit is the technicians' own as before. */}
            <div>
              <Checkbox name="askHolders" label="Ask the people who hold these assets to confirm them" />
              <p className="mt-1 text-xs text-slate-500">Each person sees the audit on their Assets tab in the portal and marks what they hold Audited or Missing. You can still record any asset yourself; your mark replaces theirs.</p>
            </div>
            <p className="text-xs text-slate-500">The audit lists the assets you can edit that match (disposed ones are left out).</p>
          </ActionForm>
        </Card>
      ) : null}
    </div>
  );
}
