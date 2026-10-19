import { redirect } from "next/navigation";
import { can, requireUser } from "@/lib/auth/session";
import { ADMIN_SECTIONS } from "./nav";
import { SetupFrame } from "./setup-nav";

/** Setup pages: the tree of settings on the left and a breadcrumb bar over each page, as in the reference. */
export default async function AdminLayout({ children }: LayoutProps<"/admin">) {
  const user = await requireUser();
  const sections = ADMIN_SECTIONS.filter((s) => can(user, s.module, "manage"));
  if (sections.length === 0) redirect("/forbidden");

  // Only what the frame shows goes to the client: no permission names.
  return <SetupFrame sections={sections.map((s) => ({ title: s.title, links: s.links }))}>{children}</SetupFrame>;
}
