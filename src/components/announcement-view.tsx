import Link from "next/link";
import { BackButton, MetaSep, ModuleIcon, PropertiesPanel, PropRow, RecordScreen } from "@/components/screens";
import { Badge } from "@/components/ui";
import { formatDateTime } from "@/lib/time";
import type { openAnnouncement } from "@/lib/announcements";

/**
 * One announcement as a record page, shared by the console and the portal; `back` leads to the
 * caller's list, and `about` (console only) to the problem, change or release it was made from.
 */
export function AnnouncementView({
  a,
  back,
  about = null,
}: {
  a: NonNullable<Awaited<ReturnType<typeof openAnnouncement>>>;
  back: { href: string; label: string };
  about?: { ref: string; title: string; href: string } | null;
}) {
  const type = a.type ? <Badge color={a.type.color}>{a.type.name}</Badge> : null;
  const priority = a.priority ? <Badge color={a.priority.color}>{a.priority.name}</Badge> : null;
  return (
    <RecordScreen
      actions={<BackButton href={back.href} label={back.label} />}
      icon={<ModuleIcon module="announcement" size="lg" />}
      title={a.title}
      badges={
        <>
          {type}
          {priority}
        </>
      }
      meta={
        <>
          <span>
            {formatDateTime(a.startsAt)}
            {a.endsAt ? ` until ${formatDateTime(a.endsAt)}` : ""}
          </span>
          {a.createdBy ? (
            <>
              <MetaSep />
              <span>by {a.createdBy.name}</span>
            </>
          ) : null}
          <MetaSep />
          {/* The only place the count is shown. */}
          <span>
            {a.viewCount} {a.viewCount === 1 ? "view" : "views"}
          </span>
        </>
      }
      aside={
        <PropertiesPanel>
          <PropRow label="Type">{type}</PropRow>
          <PropRow label="Priority">{priority}</PropRow>
          <PropRow label="Starts">{formatDateTime(a.startsAt)}</PropRow>
          <PropRow label="Ends">{a.endsAt ? formatDateTime(a.endsAt) : null}</PropRow>
          {about ? (
            <PropRow label="About">
              <Link href={about.href} className="text-indigo-700 hover:underline">
                {about.ref}
              </Link>{" "}
              {about.title}
            </PropRow>
          ) : null}
        </PropertiesPanel>
      }
    >
      <p className="text-[0.8667rem] whitespace-pre-wrap text-sd-text">{a.body}</p>
    </RecordScreen>
  );
}
