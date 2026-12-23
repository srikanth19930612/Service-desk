import { redirect } from "next/navigation";
import { ConsoleShell } from "@/components/console-shell";
import { requireUser } from "@/lib/auth/session";
import { privacyNoticeDue } from "@/lib/privacy/notice-data";

/** The technician console: technicians only; requesters go to the portal. */
export default async function ConsoleLayout({ children }: LayoutProps<"/">) {
  const user = await requireUser();
  if (user.userType !== "TECHNICIAN") redirect("/portal");
  // Phase 418: a privacy notice not yet acknowledged comes first.
  if (await privacyNoticeDue(user)) redirect("/privacy-notice");
  return <ConsoleShell user={user}>{children}</ConsoleShell>;
}
