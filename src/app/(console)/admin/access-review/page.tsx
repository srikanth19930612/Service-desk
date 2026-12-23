import Link from "next/link";
import { ActionForm } from "@/components/action-form";
import { Badge, Card, Checkbox, DownloadLink, Field, PageHeader, Table, Td, Textarea } from "@/components/ui";
import { ACCESS_FLAGS, daysSince, FLAG_LABELS, readSummary, REVIEW_EVERY_DAYS, signsInWith, summarize } from "@/lib/access/review";
import { accessRows, reviewHistory } from "@/lib/access/review-data";
import { requireAdmin } from "@/lib/auth/session";
import { formatDateTime } from "@/lib/time";
import { recordAccessReview } from "./actions";

const FLAG_COLOR = "#b45309";

/** Phase 417: Setup > Access review. Who can use the desk and with what rights, to look through every 90 days. */
export default async function AccessReviewPage({ searchParams }: PageProps<"/admin/access-review">) {
  await requireAdmin("admin.users");
  const only = (await searchParams).show === "flagged";
  const now = new Date();
  const [all, history] = await Promise.all([accessRows(now), reviewHistory()]);
  const summary = summarize(all);
  const rows = only ? all.filter((r) => r.flags.length) : all;
  const last = history[0] ?? null;
  const days = daysSince(last?.createdAt ?? null, now);
  const due = days === null || days > REVIEW_EVERY_DAYS;

  return (
    <div className="space-y-4">
      <PageHeader
        title="Access review"
        description={`Everyone who can do more than a requester: their roles, the Setup areas they can change, how they sign in and when they last did. Look through the list every ${REVIEW_EVERY_DAYS} days, turn off or trim what is no longer needed, then record that you did.`}
        actions={<DownloadLink href="/admin/access-review/export">Export CSV</DownloadLink>}
      />

      <Card className="space-y-1 p-4 text-sm text-slate-700" data-testid="access-review-state" data-due={due ? "yes" : "no"}>
        <p className="font-medium text-sd-title">
          {last ? `Last reviewed ${formatDateTime(last.createdAt)} by ${last.reviewerName}.` : "No review is recorded yet."}{" "}
          {due ? "A review is due." : `The next one is due in ${REVIEW_EVERY_DAYS - (days ?? 0)} ${REVIEW_EVERY_DAYS - (days ?? 0) === 1 ? "day" : "days"}.`}
        </p>
        <p>
          {summary.accounts} {summary.accounts === 1 ? "account" : "accounts"}, {summary.technicians} of them technicians; {summary.withSetupRights} can change Setup; {summary.flagged} to look at.
        </p>
        {summary.flagged ? (
          <ul className="list-disc pl-5">
            {ACCESS_FLAGS.filter((f) => summary.byFlag[f]).map((f) => (
              <li key={f}>
                {FLAG_LABELS[f]}: {summary.byFlag[f]}
              </li>
            ))}
          </ul>
        ) : null}
      </Card>

      <p className="flex gap-3 text-sm">
        {only ? (
          <Link href="/admin/access-review" className="text-indigo-700 hover:underline">
            Show every account
          </Link>
        ) : summary.flagged ? (
          <Link href="/admin/access-review?show=flagged" className="text-indigo-700 hover:underline">
            Show only the {summary.flagged} to look at
          </Link>
        ) : null}
      </p>

      <Table head={["Name", "Type", "Roles", "Setup rights", "Signs in with", "Two-factor", "Last sign-in", "To look at"]} empty="No accounts.">
        {rows.map((r) => (
          <tr key={r.id} data-flagged={r.flags.length ? "yes" : "no"}>
            <Td>
              <Link href={`/admin/users/${r.id}`} className="font-medium text-indigo-700 hover:underline">
                {r.name}
              </Link>
              <div className="text-xs text-slate-500">{r.email}</div>
            </Td>
            <Td>{r.userType === "TECHNICIAN" ? "Technician" : "Requester"}</Td>
            <Td>{r.roles.length ? r.roles.join(", ") : "—"}</Td>
            <Td>{r.setupAreas.length ? r.setupAreas.join(", ") : "—"}</Td>
            <Td>{signsInWith(r)}</Td>
            <Td>{r.twoFactor ? "On" : "Off"}</Td>
            <Td className="whitespace-nowrap">{r.lastLoginAt ? formatDateTime(r.lastLoginAt) : "Never"}</Td>
            <Td>
              {r.flags.length ? (
                <div className="flex flex-wrap gap-1">
                  {r.flags.map((f) => (
                    <Badge key={f} color={FLAG_COLOR}>
                      {FLAG_LABELS[f]}
                    </Badge>
                  ))}
                </div>
              ) : (
                "—"
              )}
            </Td>
          </tr>
        ))}
      </Table>

      <Card className="max-w-3xl p-4">
        <h2 className="mb-2 text-base font-semibold text-sd-title">Record this review</h2>
        <p className="mb-3 text-sm text-slate-600">
          Recording keeps the date, your name and the counts above: proof, for an audit, that someone looked. It changes no account.
        </p>
        <ActionForm action={recordAccessReview} submitLabel="Record this review" className="space-y-3">
          <Field label="Note (optional)" name="note" hint="What you changed, or why something flagged stays as it is.">
            <Textarea name="note" maxLength={1000} />
          </Field>
          <Checkbox name="confirm" label="I have looked through every account in this list" />
        </ActionForm>
      </Card>

      <section aria-label="Earlier reviews" className="space-y-2">
        <h2 className="text-base font-semibold text-sd-title">Earlier reviews</h2>
        <Table head={["Reviewed", "By", "Accounts", "Can change Setup", "To look at", "Note"]} empty="None yet.">
          {history.map((h) => {
            const s = readSummary(h.summary);
            return (
              <tr key={h.id}>
                <Td className="whitespace-nowrap">{formatDateTime(h.createdAt)}</Td>
                <Td>{h.reviewerName}</Td>
                <Td>{s?.accounts ?? "—"}</Td>
                <Td>{s?.withSetupRights ?? "—"}</Td>
                <Td>{s?.flagged ?? "—"}</Td>
                <Td className="max-w-md">{h.note ?? "—"}</Td>
              </tr>
            );
          })}
        </Table>
      </section>
    </div>
  );
}