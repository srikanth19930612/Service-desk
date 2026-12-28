import type { ReactNode } from "react";
import { Download } from "lucide-react";
import { DownloadLink, PageHeader } from "@/components/ui";
import { db } from "@/lib/db";
import { formatTime } from "@/lib/time";
import { vaultReady } from "@/lib/vault/box";
import { FORMAT_COLUMNS } from "@/lib/vault/format";
import { MAX_VAULT_ROWS } from "@/lib/vault/import";
import { unlockedUntil } from "@/lib/vault/service";
import { requireVault } from "@/lib/vault/session";
import { UnlockBar } from "../vault-ui";
import { VaultOff } from "../vault-off";
import { VaultImportForm } from "./import-form";

function Step({ n, title, children }: { n: number; title: string; children: ReactNode }) {
  return (
    <section className="rounded-lg bg-white p-5 shadow-card">
      <h2 className="flex items-center gap-2.5 text-base font-semibold text-sd-title">
        <span className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-indigo-50 text-[0.8125rem] text-indigo-700">{n}</span>
        {title}
      </h2>
      <div className="mt-3 space-y-3 text-[0.875rem] text-sd-text sm:pl-[2.375rem]">{children}</div>
    </section>
  );
}

/**
 * Phase 422: logins from a file. You choose the file yourself; it is read once, sealed row by row and
 * never kept. Phase 512: one Excel format, given here and taken back here; nothing else is read.
 */
export default async function VaultImportPage() {
  const { actor } = await requireVault("edit");
  const header = <PageHeader back={{ href: "/passwords", label: "Passwords" }} title="Upload Excel" description="Many passwords at once, in one Excel format. You see what would be added before anything is." />;
  if (!vaultReady()) {
    return (
      <div>
        {header}
        <VaultOff />
      </div>
    );
  }
  const [until, me] = await Promise.all([unlockedUntil(actor), db.user.findUnique({ where: { id: actor.id }, select: { totpEnabledAt: true } })]);
  return (
    <div>
      {header}
      <UnlockBar until={until?.toISOString() ?? null} time={formatTime(until)} appReady={!!me?.totpEnabledAt} />
      <div className="max-w-6xl space-y-4">
        <Step n={1} title="Download the format">
          <p>An empty Excel file with the right columns. Your sites and the types are in it already, to choose from a list.</p>
          <DownloadLink href="/passwords/import/format" variant="primary">
            <Download aria-hidden className="h-4 w-4" />
            Download the format
          </DownloadLink>
        </Step>
        <Step n={2} title="Write one line for each password">
          <div className="overflow-x-auto rounded border border-sd-border" tabIndex={0} role="region" aria-label="The columns of the format">
            <table className="min-w-full text-[0.8125rem]">
              <thead className="bg-slate-50 text-left text-xs text-sd-muted">
                <tr>
                  {FORMAT_COLUMNS.map((c) => (
                    <th key={c.id} scope="col" className="whitespace-nowrap px-2.5 py-2 font-semibold">
                      {c.label}
                      {c.needed ? <span className="text-red-700"> *</span> : null}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                <tr className="border-t border-sd-border">
                  {FORMAT_COLUMNS.map((c) => (
                    <td key={c.id} className="whitespace-nowrap px-2.5 py-2">
                      {c.example}
                    </td>
                  ))}
                </tr>
                <tr className="border-t border-sd-border align-top text-xs text-sd-muted">
                  {FORMAT_COLUMNS.map((c) => (
                    <td key={c.id} className="min-w-24 px-2.5 py-2">
                      {c.about}
                    </td>
                  ))}
                </tr>
              </tbody>
            </table>
          </div>
          <p className="text-[0.8125rem] text-sd-muted">
            <span className="text-red-700">*</span> must be filled in. Do not change the column names. Up to {MAX_VAULT_ROWS} lines in one file.
          </p>
        </Step>
        <Step n={3} title="Upload it">
          <VaultImportForm unlocked={!!until} />
        </Step>
      </div>
    </div>
  );
}
