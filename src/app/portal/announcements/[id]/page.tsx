import { notFound } from "next/navigation";
import { AnnouncementView } from "@/components/announcement-view";
import { PageHeader } from "@/components/ui";
import { openAnnouncement } from "@/lib/announcements";
import { requireUser } from "@/lib/auth/session";

export default async function PortalAnnouncementPage({ params }: PageProps<"/portal/announcements/[id]">) {
  const user = await requireUser();
  const a = await openAnnouncement((await params).id, user, "portal");
  if (!a) notFound();
  return (
    <div className="space-y-4">
      <PageHeader back={{ href: "/portal/announcements", label: "Announcements" }} title={a.title} />
      <AnnouncementView a={a} />
    </div>
  );
}
