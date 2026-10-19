import { notFound } from "next/navigation";
import { AnnouncementView } from "@/components/announcement-view";
import { PageHeader } from "@/components/ui";
import { openAnnouncement } from "@/lib/announcements";
import { requireUser } from "@/lib/auth/session";

export default async function AnnouncementPage({ params }: PageProps<"/announcements/[id]">) {
  const user = await requireUser();
  const a = await openAnnouncement((await params).id, user, "console");
  if (!a) notFound();
  return (
    <div className="space-y-4">
      <PageHeader title={a.title} />
      <AnnouncementView a={a} />
    </div>
  );
}
