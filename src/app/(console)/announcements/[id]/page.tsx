import { notFound } from "next/navigation";
import { AnnouncementDiscussion, FollowButton } from "@/components/announcement-discussion";
import { AnnouncementView } from "@/components/announcement-view";
import { openAnnouncement } from "@/lib/announcements";
import { can, requireUser } from "@/lib/auth/session";
import { announcementAbout } from "@/lib/record-announcements";

export default async function AnnouncementPage({ params }: PageProps<"/announcements/[id]">) {
  const user = await requireUser();
  const a = await openAnnouncement((await params).id, user, "console");
  if (!a) notFound();
  const tech = user.userType === "TECHNICIAN";
  // Technicians see which request, problem, change or release it was made from.
  const about = tech ? await announcementAbout(a) : null;
  return (
    <AnnouncementView
      a={a}
      back={{ href: "/announcements", label: "announcements" }}
      about={about}
      showAccess={tech}
      follow={<FollowButton id={a.id} where="console" following={a.following} />}
      discussion={<AnnouncementDiscussion id={a.id} reader={user} where="console" canModerate={can(user, "admin.portal", "manage")} />}
    />
  );
}
