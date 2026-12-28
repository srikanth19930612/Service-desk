import { redirect } from "next/navigation";
import { PageHeader, Table, Td } from "@/components/ui";
import { requirePermission } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { formatDateTime } from "@/lib/time";

const ROWS = 200;

/** Phase 513: what the automations sent: when, to whom and about what. */
export default async function AutomationLogPage() {
  const { scope } = await requirePermission("admin.automation", "manage");
  if (scope !== "ALL") redirect("/forbidden");
  const runs = await db.automationRun.findMany({ orderBy: { at: "desc" }, take: ROWS });
  return (
    <div>
      <PageHeader back={{ href: "/automation", label: "Automation manager" }} title="What was sent" description="Every mail the automations sent, to whom and about what. A day with nothing to tell sends nothing and is not listed." />
      <Table head={["When", "Automation", "To", "About"]} empty="Nothing has been sent yet.">
        {runs.map((r) => (
          <tr key={r.id} data-run={r.status}>
            <Td className="whitespace-nowrap">{formatDateTime(r.at)}</Td>
            <Td className="font-semibold text-sd-title">{r.name}</Td>
            <Td>{r.status === "FAILED" ? "—" : r.people.join(", ")}</Td>
            <Td className="min-w-56">
              {r.status === "FAILED" ? (
                <span className="text-red-700">Failed: {r.error}</span>
              ) : (
                <details>
                  <summary className="cursor-pointer whitespace-nowrap">
                    {r.items} {r.items === 1 ? "line" : "lines"} in {r.mails} {r.mails === 1 ? "mail" : "mails"}
                  </summary>
                  <ul className="mt-1.5 list-outside list-disc pl-5 space-y-0.5 text-sd-muted">
                    {r.lines.map((l, i) => (
                      <li key={i}>{l}</li>
                    ))}
                    {r.items > r.lines.length ? <li>and {r.items - r.lines.length} more</li> : null}
                  </ul>
                </details>
              )}
            </Td>
          </tr>
        ))}
      </Table>
      {runs.length === ROWS ? <p className="mt-3 text-xs text-sd-muted">The latest {ROWS} are listed.</p> : null}
    </div>
  );
}
