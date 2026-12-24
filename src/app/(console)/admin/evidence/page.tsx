import { redirect } from "next/navigation";
import { DateTime } from "luxon";
import { Button, Card, Field, Input, PageHeader, Table, Td } from "@/components/ui";
import { can, requireAdmin } from "@/lib/auth/session";
import { earlierPacks, EVIDENCE_MAX_DAYS, EVIDENCE_PATH, EVIDENCE_RIGHTS, EVIDENCE_ROW_LIMIT } from "@/lib/evidence/pack";
import { byteSize } from "@/lib/monitoring/checks";
import { appTimeZone, formatDateTime } from "@/lib/time";

/**
 * Phase 433: Setup > Evidence pack. One ZIP for a review of how the desk is run, made for a period
 * and downloaded at once; the desk keeps no copy, only the audit entry with the pack's SHA-256.
 */
export default async function EvidencePage() {
  const user = await requireAdmin("admin.data");
  // The pack shows who can do what as well as the logs: it needs both rights.
  if (!EVIDENCE_RIGHTS.every((right) => can(user, right, "manage"))) redirect("/forbidden");
  const today = DateTime.now().setZone(appTimeZone()).startOf("day");
  const packs = await earlierPacks();

  return (
    <div className="max-w-4xl space-y-4">
      <PageHeader
        title="Evidence pack"
        description="One ZIP of records for an auditor or a customer's security review: who can do what, the access reviews, sign-ins and security events, changes to access and settings, backups and restore drills, and the desk's own checks."
      />

      <Card className="p-5">
        {/* A plain form: the browser downloads what the address gives back. */}
        <form method="post" action={`${EVIDENCE_PATH}/pack`} className="space-y-4" aria-label="Make an evidence pack">
          <div className="flex flex-wrap gap-4">
            <Field label="From" name="from">
              <Input name="from" type="date" required defaultValue={today.minus({ days: 89 }).toISODate()!} max={today.toISODate()!} className="w-44" />
            </Field>
            <Field label="To" name="to">
              <Input name="to" type="date" required defaultValue={today.toISODate()!} max={today.toISODate()!} className="w-44" />
            </Field>
          </div>
          <p className="text-[0.8125rem] text-slate-600">
            Whole days in the desk&apos;s time zone, at most {EVIDENCE_MAX_DAYS} days. A log in the pack holds at most {EVIDENCE_ROW_LIMIT.toLocaleString("en-US")} rows; the pack says so when one was cut short.
          </p>
          <Button type="submit">Make the pack</Button>
        </form>
      </Card>

      <Card className="space-y-2 p-5 text-[0.875rem] text-slate-700">
        <h2 className="text-base font-semibold text-sd-text">What is in it, and what never is</h2>
        <ul className="list-disc space-y-1 pl-5">
          <li>As the desk is today: its version and sign-in rules, the System status checks, every account that can do more than a requester with its roles and two-factor state, what each role allows, and the API keys that work.</li>
          <li>For the period: access reviews, sign-ins and security events, changes to accounts, roles, API keys and settings, backups with their SHA-256, restore drills, errors and announced problems, the personal-data log, data exports, and counts of password vault use.</li>
          <li>A list of its files with the SHA-256 of each, and a note that says what each file shows.</li>
        </ul>
        <p>
          Never in it: a password or its hash, a two-factor secret or recovery code, a session or reset token, an API key, a server secret, or anything from the password vault but counts. Settings appear
          by the names of what was saved, not their values.
        </p>
        <p>
          The pack holds personal data: names, mail addresses, the addresses people signed in from, and error texts as the desk logged them, which may quote the subject of a mail. Hand it only to someone who
          may see those, and delete your copy when it has done its work.
        </p>
      </Card>

      <section aria-labelledby="earlier-title">
        <Card className="space-y-3 p-5">
          <h2 id="earlier-title" className="text-base font-semibold">
            Packs made before
          </h2>
          <p className="text-[0.875rem] text-slate-700">
            The desk keeps no pack, only this record of each. A pack someone shows you is this desk&apos;s if the SHA-256 of its ZIP is in this list (the Audit log holds the same entries for good).
          </p>
          {packs.length ? (
            <Table head={["Made", "By", "Period", "Size", "SHA-256 of the ZIP"]}>
              {packs.map((p) => (
                <tr key={`${p.at.toISOString()}-${p.sha256}`} data-pack={p.sha256}>
                  <Td>{formatDateTime(p.at)}</Td>
                  <Td>{p.by}</Td>
                  <Td>
                    {p.from} to {p.to}
                  </Td>
                  <Td>{byteSize(p.bytes)}</Td>
                  <Td>
                    <code className="break-all text-[0.75rem]">{p.sha256}</code>
                  </Td>
                </tr>
              ))}
            </Table>
          ) : (
            <p className="text-[0.875rem] text-slate-600">None yet.</p>
          )}
        </Card>
      </section>
    </div>
  );
}
