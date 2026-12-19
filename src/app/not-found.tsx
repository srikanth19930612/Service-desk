import type { Metadata } from "next";
import { NotFoundPage } from "@/components/status-page";
import { getCurrentUser } from "@/lib/auth/session";

export const metadata: Metadata = { title: "Page not found" };

/** Phase 392: any address that leads nowhere, and the pages outside the console and the portal. */
export default async function NotFound() {
  const user = await getCurrentUser();
  return (
    <NotFoundPage
      full
      links={
        !user
          ? [{ href: "/login", label: "Go to sign in" }]
          : user.userType === "TECHNICIAN"
            ? [
                { href: "/", label: "Back to home" },
                { href: "/search", label: "Search" },
              ]
            : [
                { href: "/portal", label: "Back to home" },
                { href: "/portal/search", label: "Search" },
              ]
      }
    />
  );
}
