import Link from "next/link";
import { Card, PageHeader } from "@/components/ui";
import { requireAdmin } from "@/lib/auth/session";
import { isWizardModule, WIZARD_MODULES, type WizardModule } from "@/lib/imports/wizard";
import { WizardForm } from "./wizard-form";

export default async function ImportWizardPage({ searchParams }: PageProps<"/admin/import">) {
  await requireAdmin("admin.data");
  const sp = await searchParams;
  const mod: WizardModule = typeof sp.module === "string" && isWizardModule(sp.module) ? sp.module : "sites";
  const m = WIZARD_MODULES[mod];
  return (
    <div className="space-y-4">
      <PageHeader
        title="Import data"
        description="Load data from a CSV file. Check the file first; nothing is written until every row is fine."
        actions={
          <Link href="/admin/import-history" className="text-sm text-indigo-700 hover:underline">
            Import history
          </Link>
        }
      />
      <nav className="flex flex-wrap gap-1 text-sm" aria-label="What to import">
        {(Object.keys(WIZARD_MODULES) as WizardModule[]).map((k) => (
          <Link
            key={k}
            href={`/admin/import?module=${k}`}
            aria-current={k === mod ? "page" : undefined}
            className={`rounded-md px-2.5 py-1 ${k === mod ? "bg-indigo-50 font-medium text-indigo-700" : "text-slate-600 hover:bg-slate-100"}`}
          >
            {WIZARD_MODULES[k].label}
          </Link>
        ))}
        <Link href="/admin/users/import" className="rounded-md px-2.5 py-1 text-slate-600 hover:bg-slate-100">
          Users
        </Link>
        <Link href="/assets/import" className="rounded-md px-2.5 py-1 text-slate-600 hover:bg-slate-100">
          Assets
        </Link>
      </nav>
      <Card className="space-y-2 p-4 text-sm text-slate-700">
        <p>
          Columns for {m.label.toLowerCase()}: <code className="text-xs">{m.columns.join(", ")}</code>.
        </p>
        <p>
          {mod === "requests"
            ? "Past tickets are always added as new requests with their own dates. Requesters and technicians must already exist (match by email); no emails are sent and no SLA is applied."
            : mod === "categories"
              ? "Each row adds a category, and optionally a sub category and an item under it, when they do not exist yet."
              : mod === "projects"
                ? "A row whose Project ID is an existing project's number updates it, changing only the cells that are filled in; other rows add projects. People are matched by email or name, the rest by name. The columns are named as in the reference's export; its actual hours and cost, creator and dates of creation and deletion are not read."
                : "Records are matched by name: existing ones change only the cells that are filled in."}
        </p>
        <a href={`data:text/csv;charset=utf-8,${encodeURIComponent(m.sample)}`} download={`${mod}-sample.csv`} className="text-indigo-700 hover:underline">
          Download a sample file
        </a>
      </Card>
      <WizardForm key={mod} module={mod} />
    </div>
  );
}
