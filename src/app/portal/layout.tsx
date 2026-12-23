import { redirect } from "next/navigation";
import { PortalShell } from "@/components/portal-shell";
import { requireUser } from "@/lib/auth/session";
import { privacyNoticeDue } from "@/lib/privacy/notice-data";

/** The self-service portal, open to every signed-in person. */
export default async function PortalLayout({ children }: LayoutProps<"/portal">) {
  const user = await requireUser();
  // Phase 418: a privacy notice not yet acknowledged comes first.
  if (await privacyNoticeDue(user)) redirect("/privacy-notice");
  return <PortalShell user={user}>{children}</PortalShell>;
}
