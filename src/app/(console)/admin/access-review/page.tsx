import Link from "next/link";
import { ActionForm } from "@/components/action-form";
import { Badge, Card, Checkbox, DownloadLink, Field, PageHeader, Table, Td, Textarea } from "@/components/ui";
import { ACCESS_FLAGS, daysSince, FLAG_LABELS, KEY_FLAG_LABELS, KEY_FLAGS, readSummary, REVIEW_EVERY_DAYS, signsInWith, summarize } from "@/lib/access/review";
import { accessKeys, accessRows, reviewHistory } from "@/lib/access/review-data";
import { API_SCOPES, isScope } from "@/lib/api/keys";
import { requireAdmin } from "@/lib/auth/session";
import { formatDateTime } from "@/lib/time";
import { recordAccessReview } from "./actions";

const FLAG_COLOR = "#b45309";

/**
 * Phase 417: Setup > Access review. Who can use the desk and with what rights, to look through every 90 days.
 * Phase 430: the API keys that still work are part of the same look.
 */
export default async function AccessReviewPage({ searchParams }: PageProps<"/admin/access-review">) {
  await requireAdmin("admin.users");
  const only = (await searchParams).show === "flagged";
  const now = new Date();
  const [all, allKeys, history] = await Promise.all([accessRows(now), accessKeys(now), reviewHistory()]);
  const summary = summarize(all, allKeys);
  const keySummary = summary.keys!;
  const toLookAt = summary.flagged + keySummary.flagged;
  const rows = only ? all.filter((r) => r.flags.length) : all;
  const keys = only ? allKeys.filter((k) => k.flags.length) : allKeys;
  const last = history[0] ?? null;
  const days = daysSince(last?.createdAt ?? null, now);
  const due = days === null || days > REVIEW_EVERY_DAYS;

  return (
    <div className="space-y-4">
      <PageHeader
        title="Access review"
        description={`Everyone who can do more than a requester: their roles, the Setup areas they can change, how they sign in and when they last did. Below them, the API keys other systems sign in with. Look through both lists every ${REVIEW_EVERY_DAYS} days, turn off or trim what is no longer needed, then record that you did.`}
        actions={
          <>
            <DownloadLink href="/admin/access-review/export">Export CSV</DownloadLink>
            <DownloadLink href="/admin/access-review/export?list=keys">Export API keys</DownloadLink>
          </>
        }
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
        <p data-testid="access-review-keys">
          {keySummary.total} {keySummary.total === 1 ? "API key works" : "API keys work"} today; {keySummary.flagged} to look at.
        </p>
        {keySummary.flagged ? (
          <ul className="list-disc pl-5">
            {KEY_FLAGS.filter((f) => keySummary.byFlag[f]).map((f) => (
              <li key={f}>
                {KEY_FLAG_LABELS[f]}: {keySummary.byFlag[f]}
              </li>
            ))}
          </ul>
        ) : null}
      </Card>

      <p className="flex gap-3 text-sm">
        {only ? (
          <Link href="/admin/access-review" className="text-indigo-700 hover:underline">
            Show every account and key
          </Link>
        ) : toLookAt ? (
          <Link href="/admin/access-review?show=flagged" className="text-indigo-700 hover:underline">
            Show only the {toLookAt} to look at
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

      <section aria-label="API keys" className="space-y-2">
        <h2 className="text-base font-semibold text-sd-title">API keys</h2>
        <p className="text-sm text-slate-600">
          The keys that work today. A key does what it was made for, as the person it acts as; revoke one under{" "}
          <Link href="/admin/api-keys" className="text-indigo-700 hover:underline">
            Setup &gt; API keys
          </Link>
          . Revoked keys and keys past their end are not listed: they open nothing.
        </p>
        <Table head={["Name", "Starts with", "Acts as", "May", "Made", "Last used", "Ends", "To look at"]} empty={only ? "No API key to look at." : "No API key works today."}>
          {keys.map((k) => (
            <tr key={k.id} data-review-key={k.prefix} data-key-flagged={k.flags.length ? "yes" : "no"}>
              <Td className="font-medium text-sd-title">{k.name}</Td>
              <Td className="font-mono text-xs">{k.prefix}…</Td>
              <Td>
                <Link href={`/admin/users/${k.actsAs.id}`} className="text-indigo-700 hover:underline">
                  {k.actsAs.name}
                </Link>
              </Td>
              <Td>{k.scopes.map((s) => (isScope(s) ? API_SCOPES[s] : s)).join(", ") || "—"}</Td>
              <Td className="whitespace-nowrap">
                {formatDateTime(k.createdAt)}
                {k.madeBy ? <div className="text-xs text-slate-500">by {k.madeBy}</div> : null}
              </Td>
              <Td className="whitespace-nowrap">{k.lastUsedAt ? formatDateTime(k.lastUsedAt) : "Never"}</Td>
              <Td className="whitespace-nowrap">{k.expiresAt ? formatDateTime(k.expiresAt) : "No end date"}</Td>
              <Td>
                {k.flags.length ? (
                  <div className="flex flex-wrap gap-1">
                    {k.flags.map((f) => (
                      <Badge key={f} color={FLAG_COLOR}>
                        {KEY_FLAG_LABELS[f]}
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
      </section>

      <Card className="max-w-3xl p-4">
        <h2 className="mb-2 text-base font-semibold text-sd-title">Record this review</h2>
        <p className="mb-3 text-sm text-slate-600">
          Recording keeps the date, your name and the counts above: proof, for an audit, that someone looked. It changes no account and no key.
        </p>
        <ActionForm action={recordAccessReview} submitLabel="Record this review" className="space-y-3">
          <Field label="Note (optional)" name="note" hint="What you changed, or why something flagged stays as it is.">
            <Textarea name="note" maxLength={1000} />
          </Field>
          <Checkbox name="confirm" label="I have looked through every account and API key on this page" />
        </ActionForm>
      </Card>

      <section aria-label="Earlier reviews" className="space-y-2">
        <h2 className="text-base font-semibold text-sd-title">Earlier reviews</h2>
        <Table head={["Reviewed", "By", "Accounts", "Can change Setup", "To look at", "API keys", "Keys to look at", "Note"]} empty="None yet.">
          {history.map((h) => {
            const s = readSummary(h.summary);
            return (
              <tr key={h.id}>
                <Td className="whitespace-nowrap">{formatDateTime(h.createdAt)}</Td>
                <Td>{h.reviewerName}</Td>
                <Td>{s?.accounts ?? "—"}</Td>
                <Td>{s?.withSetupRights ?? "—"}</Td>
                <Td>{s?.flagged ?? "—"}</Td>
                <Td>{s?.keys ? s.keys.total : "—"}</Td>
                <Td>{s?.keys ? s.keys.flagged : "—"}</Td>
                <Td className="max-w-md">{h.note ?? "—"}</Td>
              </tr>
            );
          })}
        </Table>
      </section>
    </div>
  );
}