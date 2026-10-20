import { notFound } from "next/navigation";
import { AnnouncementView } from "@/components/announcement-view";
import { openAnnouncement } from "@/lib/announcements";
import { requireUser } from "@/lib/auth/session";
import { announcementAbout } from "@/lib/record-announcements";

export default async function AnnouncementPage({ params }: PageProps<"/announcements/[id]">) {
  const user = await requireUser();
  const a = await openAnnouncement((await params).id, user, "console");
  if (!a) notFound();
  // Technicians see which problem, change or release it was made from.
  const about = user.userType === "TECHNICIAN" ? await announcementAbout(a) : null;
  return <AnnouncementView a={a} back={{ href: "/announcements", label: "announcements" }} about={about} />;
}
