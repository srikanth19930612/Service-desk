import Link from "next/link";
import { Badge, Card, PageHeader } from "@/components/ui";
import { requireUser } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { formatDateTime } from "@/lib/time";

export default async function PortalAnnouncements() {
  await requireUser();
  const now = new Date();
  const announcements = await db.announcement.findMany({
    where: { showToRequesters: true, startsAt: { lte: now }, OR: [{ endsAt: null }, { endsAt: { gt: now } }] },
    orderBy: { startsAt: "desc" },
    include: { type: { select: { name: true, color: true } } },
  });
  return (
    <div className="max-w-3xl space-y-4">
      <PageHeader title="Announcements" />
      {announcements.length === 0 ? <p className="text-sm text-slate-500">No announcements right now.</p> : null}
      {announcements.map((a) => (
        <Card key={a.id} className="p-4">
          <h2 className="font-semibold">
            {a.type ? <Badge color={a.type.color ?? undefined}>{a.type.name}</Badge> : null}{" "}
            <Link href={`/portal/announcements/${a.id}`} className="hover:underline">
              {a.title}
            </Link>
          </h2>
          <p className="text-xs text-slate-500">{formatDateTime(a.startsAt)}</p>
          <p className="mt-2 text-sm whitespace-pre-wrap">{a.body}</p>
        </Card>
      ))}
    </div>
  );
}
