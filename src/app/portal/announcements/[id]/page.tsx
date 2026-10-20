import { notFound } from "next/navigation";
import { AnnouncementView } from "@/components/announcement-view";
import { openAnnouncement } from "@/lib/announcements";
import { requireUser } from "@/lib/auth/session";

export default async function PortalAnnouncementPage({ params }: PageProps<"/portal/announcements/[id]">) {
  const user = await requireUser();
  const a = await openAnnouncement((await params).id, user, "portal");
  if (!a) notFound();
  return <AnnouncementView a={a} back={{ href: "/portal/announcements", label: "announcements" }} />;
}
