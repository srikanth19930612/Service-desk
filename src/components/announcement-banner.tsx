import Link from "next/link";
import { Megaphone } from "lucide-react";
import { bannerAnnouncements, type AnnouncementReader } from "@/lib/announcements";

/** Live announcements marked as banners that the viewer may read, across the top of the console or the portal. */
export async function AnnouncementBanner({ audience, viewer }: { audience: "console" | "portal"; viewer: AnnouncementReader }) {
  const banners = await bannerAnnouncements(viewer, audience);
  if (!banners.length) return null;
  const base = audience === "portal" ? "/portal/announcements" : "/announcements";
  return (
    <div role="region" aria-label="Announcements" className="border-b border-amber-200 bg-amber-50 px-4 py-2 text-sm text-amber-900">
      {banners.map((b) => (
        <p key={b.id} className="flex items-center gap-2">
          <Megaphone className="h-4 w-4 shrink-0" aria-hidden />
          {b.priority ? (
            <span className="rounded px-1.5 text-xs font-medium text-white" style={{ backgroundColor: b.priority.color ?? "#64748b" }}>
              {b.priority.name}
            </span>
          ) : null}
          <Link href={`${base}/${b.id}`} className="font-medium hover:underline">
            {b.title}
          </Link>
        </p>
      ))}
    </div>
  );
}
