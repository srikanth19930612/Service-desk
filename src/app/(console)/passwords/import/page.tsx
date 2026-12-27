import { Card, PageHeader } from "@/components/ui";
import { vaultReady } from "@/lib/vault/box";
import { MAX_VAULT_ROWS, VAULT_IMPORT_COLUMNS, VAULT_IMPORT_TEMPLATE } from "@/lib/vault/import";
import { CREDENTIAL_KINDS } from "@/lib/vault/kinds";
import { unlockedUntil } from "@/lib/vault/service";
import { requireVault } from "@/lib/vault/session";
import { UnlockBar } from "../vault-ui";
import { VaultOff } from "../vault-off";
import { VaultImportForm } from "./import-form";

/** Phase 422: logins from a CSV file. You choose the file yourself; it is read once, sealed row by row and never kept. */
export default async function VaultImportPage() {
  const { actor } = await requireVault("edit");
  const header = (
    <PageHeader
      back={{ href: "/passwords", label: "Passwords" }}
      title="Add logins from a file"
      description="Bring the logins you keep in a spreadsheet into the vault. Check the file first; nothing is written until every row is fine."
    />
  );
  if (!vaultReady()) {
    return (
      <div>
        {header}
        <VaultOff />
      </div>
    );
  }
  const until = await unlockedUntil(actor);
  return (
    <div className="space-y-4">
      {header}
      <UnlockBar until={until?.toISOString() ?? null} />
      <Card className="space-y-2 p-4 text-sm text-slate-700">
        <p>
          Columns (first line): <code className="text-xs">{VAULT_IMPORT_COLUMNS.join(", ")}</code>. Only <strong>System name</strong> and <strong>Password</strong> are always needed.{" "}
          <a href={`data:text/csv;charset=utf-8,${encodeURIComponent(VAULT_IMPORT_TEMPLATE)}`} download="passwords-template.csv" className="text-indigo-700 hover:underline">
            Download the template
          </a>
          .
        </p>
        <ul className="list-inside list-disc space-y-1">
          <li>Customer and Site are matched by name; add missing customers in Setup first. A site that belongs to a customer sets the customer by itself.</li>
          <li>
            Type is one of: {Object.values(CREDENTIAL_KINDS).join(", ")}. Anything else is kept as {CREDENTIAL_KINDS.other}.
          </li>
          <li>Several logins for one system are fine (admin, read-only, a service account): one row each, with different user names.</li>
          <li>Thirty switches of one site are thirty rows. They may have the same system name when each has its own host name or address. A row without a system name takes its host name.</li>
          <li>A login already in the vault (same customer, site, system and user name, and no other host name or address) is left as it is. Change a password on the login&apos;s own page, so the one before is kept.</li>
          <li>
            In Excel, make the Password column Text before you fill it (Excel drops leading zeros and rewrites long numbers), keep your list as a workbook, and save a
            copy as <strong>CSV UTF-8 (Comma delimited)</strong>. Correct a row in the workbook and save the copy again: a CSV file opened in Excel loses the leading zeros once more, and nobody notices.
          </li>
          <li>Up to {MAX_VAULT_ROWS} rows a file. The file is read once and never stored; the passwords and notes are sealed as they are added and are not shown in the preview.</li>
        </ul>
      </Card>
      <VaultImportForm unlocked={!!until} />
    </div>
  );
}