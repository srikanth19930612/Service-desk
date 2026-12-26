import Link from "next/link";
import { Card, PageHeader } from "@/components/ui";
import { requireAdmin } from "@/lib/auth/session";
import { isWizardModule, takesExcel, WIZARD_MODULES, type WizardModule } from "@/lib/imports/wizard";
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
        description="Load data from a file. Check it first: the check shows what would happen and writes nothing."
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
                ? "A row whose Project ID is an existing project's number updates it, changing only the cells that are filled in; other rows add projects. People are matched by email or name, the rest by name. The columns are those of a usual project export; actual hours and cost, creator and dates of creation and deletion are not read."
                : mod === "customers"
                  ? "One row for each site; repeat the customer on each of its rows. A name that differs only by Ltd, Limited, signs or capitals is the same customer. A site the desk already has goes under its customer, with its people and requests. Nothing is taken off a customer that is not in the file."
                  : mod === "contracts"
                    ? "One row for each contract. The desk finds a contract by its number: load the same file again, or next year's, and only what differs changes. Import the customers and sites first. A row without a customer is matched by the contract's name."
                    : "Records are matched by name: existing ones change only the cells that are filled in."}
        </p>
        {mod === "contracts" ? (
          <p>
            Needed for a new contract: a name, the type (AMC, CAMC, O&amp;M, Warranty or Other), the start and the end date. Dates are written as 2027-04-01 or 01-04-2027, the day first. The value is before tax. Visits (Monthly, Quarterly, Half-yearly, Yearly) are planned from today on. No mail is sent for what is loaded.
          </p>
        ) : null}
        {takesExcel(mod) ? <p>The file may be an Excel workbook (.xlsx) or a CSV. Of a workbook, the sheet that fits best is read; hidden sheets are not. A row that is not clear is left out with the reason, and the other rows can be imported.</p> : null}
        <a href={`data:text/csv;charset=utf-8,${encodeURIComponent(m.sample)}`} download={`${mod}-sample.csv`} className="text-indigo-700 hover:underline">
          Download a sample file
        </a>
      </Card>
      <WizardForm key={mod} module={mod} excel={takesExcel(mod)} />
    </div>
  );
}
