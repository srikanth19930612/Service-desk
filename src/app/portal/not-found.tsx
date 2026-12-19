import { NotFoundPage } from "@/components/status-page";

/** Phase 392: a request or article that is gone, or is not open to the person; the tabs stay. */
export default function PortalNotFound() {
  return (
    <NotFoundPage
      links={[
        { href: "/portal", label: "Back to home" },
        { href: "/portal/search", label: "Search" },
      ]}
    />
  );
}
