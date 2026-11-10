import { PortalShell } from "@/components/portal-shell";
import { requireUser } from "@/lib/auth/session";

/** The self-service portal, open to every signed-in person. */
export default async function PortalLayout({ children }: LayoutProps<"/portal">) {
  const user = await requireUser();
  return <PortalShell user={user}>{children}</PortalShell>;
}
