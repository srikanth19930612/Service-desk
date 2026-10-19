import { Badge, Card } from "@/components/ui";
import { formatDateTime } from "@/lib/time";
import type { openAnnouncement } from "@/lib/announcements";

export function AnnouncementView({ a }: { a: NonNullable<Awaited<ReturnType<typeof openAnnouncement>>> }) {
  return (
    <Card className="max-w-3xl space-y-3 p-5">
      <div className="flex flex-wrap items-center gap-2">
        {a.type ? <Badge color={a.type.color ?? undefined}>{a.type.name}</Badge> : null}
        {a.priority ? <Badge color={a.priority.color ?? undefined}>{a.priority.name}</Badge> : null}
      </div>
      <p className="text-xs text-slate-500">
        {formatDateTime(a.startsAt)}
        {a.endsAt ? ` until ${formatDateTime(a.endsAt)}` : ""}
        {a.createdBy ? ` · by ${a.createdBy.name}` : ""} · {a.viewCount} {a.viewCount === 1 ? "view" : "views"}
      </p>
      <p className="text-sm whitespace-pre-wrap">{a.body}</p>
    </Card>
  );
}
