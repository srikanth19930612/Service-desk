import { redirect } from "next/navigation";
import { requireUser } from "@/lib/auth/session";
import { setupGroupsFor } from "./groups-for";
import { SetupFrame } from "./setup-nav";

/** Setup pages: the tree of settings on the left and a breadcrumb bar over each page, as in the reference. */
export default async function AdminLayout({ children }: LayoutProps<"/admin">) {
  const user = await requireUser();
  const sections = setupGroupsFor(user.grants);
  if (sections.length === 0) redirect("/forbidden");

  return <SetupFrame sections={sections}>{children}</SetupFrame>;
}
