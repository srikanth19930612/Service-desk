import Link from "next/link";
import { ConfirmButton } from "@/components/action-form";
import { Badge, PageHeader, Table, Td } from "@/components/ui";
import type { Prisma } from "@/generated/prisma/client";
import { requireAdmin } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { BOUNCE_TEXT, bouncesOf } from "@/lib/mail/bounce";
import { formatDateTime } from "@/lib/time";
import { retryEmail } from "./actions";
import { pageNumber } from "@/lib/record-number";

const TABS = {
  received: { label: "Received", where: { direction: "INBOUND" } },
  sent: { label: "Sent", where: { direction: "OUTBOUND", status: "SENT" } },
  queued: { label: "Waiting to send", where: { direction: "OUTBOUND", status: { in: ["QUEUED", "SENDING"] } } },
  returned: { label: "Did not arrive", where: { direction: "OUTBOUND", bouncedAt: { not: null } } },
  failed: { label: "Failed", where: { direction: "OUTBOUND", status: "FAILED" } },
} satisfies Record<string, { label: string; where: Prisma.EmailMessageWhereInput }>;
type TabKey = keyof typeof TABS;

const STATUS_COLOR: Record<string, string> = { SENT: "#16a34a", FAILED: "#dc2626", QUEUED: "#d97706", SENDING: "#d97706", RECEIVED: "#2563eb", PROCESSED: "#16a34a", IGNORED: "#94a3b8" };
const PAGE = 50;

/** What the desk's mailbox received and sent, for checking mail problems. Bodies open on the detail page. */
export default async function MailboxPage({ searchParams }: PageProps<"/admin/mailbox">) {
  await requireAdmin("admin.data");
  const sp = await searchParams;
  const tab: TabKey = typeof sp.tab === "string" && sp.tab in TABS ? (sp.tab as TabKey) : "received";
  const q = typeof sp.q === "string" ? sp.q.trim().slice(0, 100) : "";
  const page = pageNumber(sp.page);
  const where: Prisma.EmailMessageWhereInput = {
    AND: [
      TABS[tab].where,
      q ? { OR: [{ subject: { contains: q, mode: "insensitive" } }, { fromAddress: { contains: q, mode: "insensitive" } }, { toAddresses: { has: q.toLowerCase() } }] } : {},
    ],
  };
  const [rows, total, counts] = await Promise.all([
    db.emailMessage.findMany({
      where,
      orderBy: { createdAt: "desc" },
      skip: (page - 1) * PAGE,
      take: PAGE,
      select: { id: true, direction: true, status: true, fromAddress: true, toAddresses: true, subject: true, createdAt: true, sentAt: true, attempts: true, lastError: true, note: true, bounces: true },
    }),
    db.emailMessage.count({ where }),
    Promise.all((Object.keys(TABS) as TabKey[]).map(async (k) => [k, await db.emailMessage.count({ where: TABS[k].where })] as const)),
  ]);
  const href = (t: TabKey, p = 1) => `/admin/mailbox?tab=${t}${q ? `&q=${encodeURIComponent(q)}` : ""}${p > 1 ? `&page=${p}` : ""}`;

  return (
    <div className="space-y-4">
      <PageHeader title="Mailbox" description="Emails the desk received and sent. Failed emails can be sent again." />
      <nav className="flex flex-wrap gap-1 border-b border-slate-200 text-sm" aria-label="Mailbox folders">
        {(Object.keys(TABS) as TabKey[]).map((k) => (
          <Link
            key={k}
            href={href(k)}
            className={`-mb-px border-b-2 px-3 py-2 ${tab === k ? "border-indigo-600 font-medium text-indigo-700" : "border-transparent text-slate-600 hover:text-slate-900"}`}
          >
            {TABS[k].label} <span className="text-xs text-slate-400">{counts.find((c) => c[0] === k)?.[1] ?? 0}</span>
          </Link>
        ))}
      </nav>
      <form method="get" className="flex gap-2" role="search">
        <input type="hidden" name="tab" value={tab} />
        <input name="q" defaultValue={q} placeholder="Subject or address" aria-label="Search emails" className="w-72 rounded-md border border-slate-300 px-3 py-1.5 text-sm" />
        <button type="submit" className="rounded-md border border-slate-300 px-3 py-1.5 text-sm hover:bg-slate-50">
          Search
        </button>
      </form>
      <Table head={[tab === "received" ? "From" : "To", "Subject", "Status", "When", ""]} empty="No emails here.">
        {rows.map((m) => (
          <tr key={m.id}>
            <Td className="max-w-56 truncate">{m.direction === "INBOUND" ? m.fromAddress : m.toAddresses.join(", ")}</Td>
            <Td>
              <Link href={`/admin/mailbox/${m.id}`} className="text-indigo-700 hover:underline">
                {m.subject || "(no subject)"}
              </Link>
              {m.lastError ? <p className="text-xs text-red-700">{m.lastError.slice(0, 160)}</p> : null}
              {bouncesOf(m.bounces).map((b) => (
                <p key={b.address} className="text-xs text-red-700">
                  {b.address}: {BOUNCE_TEXT[b.kind]}
                </p>
              ))}
              {m.note ? <p className="text-xs text-slate-500">{m.note}</p> : null}
            </Td>
            <Td>
              <Badge color={STATUS_COLOR[m.status]}>{m.status.toLowerCase()}</Badge>
              {m.attempts > 1 ? <span className="ml-1 text-xs text-slate-500">{m.attempts} tries</span> : null}
            </Td>
            <Td className="whitespace-nowrap">{formatDateTime(m.sentAt ?? m.createdAt)}</Td>
            <Td className="text-right">{m.status === "FAILED" ? <ConfirmButton action={retryEmail.bind(null, m.id)} label="Send again" variant="ghost" /> : null}</Td>
          </tr>
        ))}
      </Table>
      {total > PAGE ? (
        <div className="flex gap-3 text-sm">
          {page > 1 ? <Link href={href(tab, page - 1)} className="text-indigo-700 hover:underline">← Newer</Link> : null}
          <span className="text-slate-500">
            Page {page} of {Math.ceil(total / PAGE)}
          </span>
          {page * PAGE < total ? <Link href={href(tab, page + 1)} className="text-indigo-700 hover:underline">Older →</Link> : null}
        </div>
      ) : null}
    </div>
  );
}
