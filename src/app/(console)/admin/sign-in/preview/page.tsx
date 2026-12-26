import Link from "next/link";
import { Suspense } from "react";
import { Card, PageHeader } from "@/components/ui";
import { previewEntraSync } from "@/lib/auth/entra-sync";
import { requireAdmin } from "@/lib/auth/session";
import { SyncDetailsView } from "../sync-details";

/** Phase 480: what the next sync from Microsoft Entra ID would do. Looking changes nothing. ?adding=1: as if people without a desk account were added. */
export default async function SyncPreviewPage({ searchParams }: PageProps<"/admin/sign-in/preview">) {
  await requireAdmin("admin.users");
  const adding = (await searchParams).adding === "1";
  return (
    <div className="max-w-3xl space-y-4">
      <PageHeader back={{ href: "/admin/sign-in", label: "Sign in with Microsoft" }} title="Preview the next sync" description="What a sync from Microsoft Entra ID would do now. Looking changes nothing, in the desk or in Microsoft." />
      <Suspense
        key={String(adding)}
        fallback={
          <Card role="status" className="p-4 text-sm text-slate-600">
            Reading Microsoft Entra…
          </Card>
        }
      >
        <Preview adding={adding} />
      </Suspense>
    </div>
  );
}

async function Preview({ adding }: { adding: boolean }) {
  const p = await previewEntraSync({ adding }).catch((err: unknown) => ({ error: String((err as Error).message ?? err).slice(0, 500) }));
  if ("error" in p) return <Card className="p-4 text-sm text-red-700">{p.error}</Card>;
  if ("notRun" in p) return <Card className="p-4 text-sm text-slate-600">Fill in the tenant, the application and its secret first.</Card>;
  const { settings: s, details: d } = p;
  const off = [
    ...(s.managers ? [] : ["Fill in Reports to from the manager in Microsoft"]),
    ...(s.createDepartments ? [] : ["Make departments the desk does not have yet"]),
    ...(s.sites ? [] : ["Give a requester without a site the site named like their office"]),
  ];
  const added = Object.values(p.names).sort((a, b) => a.localeCompare(b));
  return (
    <div className="space-y-4" data-sync-preview="">
      <Card className="space-y-2 p-4 text-sm">
        <p>
          {p.fetched} Entra users read: {p.created} would be added, {p.linked} linked, {p.updated} updated, {p.turnedOff} turned off
          {p.conflicts ? `, ${p.conflicts} not matched` : ""}
          {p.skipped ? `, ${p.skipped} guests or unnamed skipped` : ""}.
        </p>
        <p>
          Managers: {d.fields.reportingToId?.has ?? 0} have one in Microsoft, {d.fields.reportingToId?.changes ?? 0} would be filled in or changed, {d.managers.leftCount} left out.
        </p>
        {off.length ? <p className="text-amber-700">Counted below as if they were on, but switched off now: {off.map((x) => `“${x}”`).join(", ")}. A sync leaves those alone until you switch them on and save.</p> : null}
        {!s.updateProfiles ? <p className="text-amber-700">Updating is switched off, so people who are already here keep their details; only people being added get them.</p> : null}
        {s.createUsers ? null : adding ? (
          <p className="text-amber-700">Counted as if “Add Entra users who have no desk account” were on, but it is switched off now: no one is added until you switch it on and save.</p>
        ) : (
          <p className="text-slate-600">
            Adding is switched off, so Entra users without a desk account are not counted.{" "}
            <Link href="/admin/sign-in/preview?adding=1" className="text-indigo-700 hover:underline" prefetch={false}>
              Show who would be added
            </Link>
          </p>
        )}
        {p.note ? <p className="text-amber-700">{p.note}</p> : null}
      </Card>
      {added.length ? (
        <details className="rounded-md border border-slate-200 bg-white px-4 py-3 text-sm">
          <summary className="cursor-pointer font-medium text-sd-title">People who would be added: {added.length}</summary>
          <ul className="mt-2 list-disc space-y-1 pl-5 text-slate-700 sm:columns-2">
            {added.map((name, i) => (
              <li key={i}>{name}</li>
            ))}
          </ul>
        </details>
      ) : null}
      <SyncDetailsView details={d} preview={{ names: p.names }} />
    </div>
  );
}
