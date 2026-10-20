import type { ReactNode } from "react";
import { ConsoleShell } from "@/components/console-shell";
import { PortalShell } from "@/components/portal-shell";
import { requireUser } from "@/lib/auth/session";

/** My approvals, open to every signed-in person: technicians see it in the console, everyone else in the portal. */
export default async function ApprovalsLayout({ children }: { children: ReactNode }) {
  const user = await requireUser();
  return user.userType === "TECHNICIAN" ? <ConsoleShell user={user}>{children}</ConsoleShell> : <PortalShell user={user}>{children}</PortalShell>;
}
