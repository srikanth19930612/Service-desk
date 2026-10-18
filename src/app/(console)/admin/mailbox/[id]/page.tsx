import Link from "next/link";
import { notFound } from "next/navigation";
import { Card, PageHeader } from "@/components/ui";
import { requireAdmin } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { formatDateTime } from "@/lib/time";

/** One email: its addresses, status and plain-text body (HTML is never rendered here). */
export default async function MailboxMessage({ params }: PageProps<"/admin/mailbox/[id]">) {
  await requireAdmin("admin.data");
  const { id } = await params;
  const m = await db.emailMessage.findUnique({ where: { id } });
  if (!m) notFound();
  const row = (label: string, value: string | null | undefined) => (
    <div className="flex gap-2 py-0.5 text-sm">
      <dt className="w-32 shrink-0 text-slate-500">{label}</dt>
      <dd className="min-w-0 break-words">{value || "—"}</dd>
    </div>
  );
  const link =
    m.entityType === "Request" && m.entityId
      ? await db.request.findUnique({ where: { id: m.entityId }, select: { number: true } }).then((r) => (r ? `/requests/${r.number}` : null))
      : null;
  return (
    <div className="max-w-4xl space-y-4">
      <Link href={`/admin/mailbox?tab=${m.direction === "INBOUND" ? "received" : m.status === "FAILED" ? "failed" : m.status === "SENT" ? "sent" : "queued"}`} className="text-sm text-indigo-700 hover:underline">
        ← Mailbox
      </Link>
      <PageHeader title={m.subject || "(no subject)"} />
      <dl>
        {row("Direction", m.direction === "INBOUND" ? "Received" : "Sent by the desk")}
        {row("Status", m.status.toLowerCase())}
        {row("From", m.fromAddress)}
        {row("To", m.toAddresses.join(", "))}
        {row("Cc", m.ccAddresses.join(", "))}
        {row("Created", formatDateTime(m.createdAt))}
        {row("Sent", m.sentAt ? formatDateTime(m.sentAt) : null)}
        {row("Attempts", String(m.attempts))}
        {row("Last error", m.lastError)}
        {row("Note", m.note)}
        {row("Message id", m.messageId)}
      </dl>
      {link ? (
        <Link href={link} className="text-sm text-indigo-700 hover:underline">
          Open the request
        </Link>
      ) : null}
      <Card className="p-4">
        <pre className="text-sm whitespace-pre-wrap break-words">{m.textBody || "(no text body)"}</pre>
      </Card>
    </div>
  );
}
