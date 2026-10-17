import Link from "next/link";
import { redirect } from "next/navigation";
import { Card, PageHeader } from "@/components/ui";
import { IMPORT_COLUMNS, MAX_IMPORT_ROWS } from "@/lib/assets/import";
import { can, requireUser } from "@/lib/auth/session";
import { ImportForm } from "./import-form";

export default async function ImportAssetsPage() {
  const user = await requireUser();
  if (!can(user, "assets", "create") || !can(user, "assets", "edit")) redirect("/forbidden");
  return (
    <div className="max-w-4xl space-y-4">
      <Link href="/assets" className="text-sm text-indigo-700 hover:underline">
        ← Assets
      </Link>
      <PageHeader title="Import assets" description={`Add or update up to ${MAX_IMPORT_ROWS.toLocaleString()} assets from a CSV file. Nothing is written unless every row is valid.`} />
      <Card className="space-y-2 p-4 text-sm text-slate-700">
        <p>
          The first line names the columns. <strong>Name</strong> and <strong>Product</strong> are required for new assets; the rest are optional:
        </p>
        <p className="font-mono text-xs">{IMPORT_COLUMNS.join(", ")}</p>
        <ul className="list-disc space-y-1 pl-5 text-slate-600">
          <li>A row whose tag matches an existing asset updates it, changing only the cells that are filled in; other rows add new assets (an empty tag is numbered for you).</li>
          <li>Product, state, site, department and vendor must match names already set up. People are matched by email and never created.</li>
          <li>Dates look like 2026-01-31. Costs are plain numbers.</li>
        </ul>
      </Card>
      <ImportForm />
    </div>
  );
}
