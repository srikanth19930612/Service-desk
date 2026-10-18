import Link from "next/link";
import { Card, PageHeader } from "@/components/ui";
import { requireAdmin } from "@/lib/auth/session";
import { USER_IMPORT_COLUMNS } from "@/lib/users/import";
import { UserImportForm } from "./import-form";

export default async function ImportUsersPage() {
  await requireAdmin("admin.users");
  return (
    <div className="max-w-4xl space-y-4">
      <Link href="/admin/users" className="text-sm text-indigo-700 hover:underline">
        ← Users
      </Link>
      <PageHeader title="Import users" description="Add or update requesters and technicians from a CSV file. Check the file first; nothing is written until every row is fine." />
      <Card className="space-y-2 p-4 text-sm text-slate-700">
        <p>
          Columns (first line): <code className="text-xs">{USER_IMPORT_COLUMNS.join(", ")}</code>. Only <strong>email</strong> is always needed; new people also need a
          name.
        </p>
        <ul className="list-inside list-disc space-y-1">
          <li>People are matched by email. For someone who already exists, only the filled-in cells change.</li>
          <li>Type is requester (the default) or technician. Technicians need at least one role; list roles and technician groups by name, separated by semicolons.</li>
          <li>Site and department are matched by name. Passwords are never imported: tick the option below to email new people an invitation link.</li>
        </ul>
      </Card>
      <UserImportForm />
    </div>
  );
}
