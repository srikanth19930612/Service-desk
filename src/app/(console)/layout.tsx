import { redirect } from "next/navigation";
import { ConsoleShell } from "@/components/console-shell";
import { requireUser } from "@/lib/auth/session";

/** The technician console: technicians only; requesters go to the portal. */
export default async function ConsoleLayout({ children }: LayoutProps<"/">) {
  const user = await requireUser();
  if (user.userType !== "TECHNICIAN") redirect("/portal");
  return <ConsoleShell user={user}>{children}</ConsoleShell>;
}
