"use client";

import { ErrorPage } from "@/components/error-page";

export default function PortalError({ error, retry }: { error: unknown; retry: () => void }) {
  return <ErrorPage error={error} retry={retry} home={{ href: "/portal", label: "Back to home" }} />;
}
