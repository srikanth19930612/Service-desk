import { NotFoundPage } from "@/components/status-page";

/** Phase 392: a record that is gone, or is not open to the person; the menu stays. */
export default function ConsoleNotFound() {
  return (
    <NotFoundPage
      links={[
        { href: "/", label: "Back to home" },
        { href: "/search", label: "Search" },
      ]}
    />
  );
}
