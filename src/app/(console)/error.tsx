"use client";

import { ErrorPage } from "@/components/error-page";

export default function ConsoleError({ error, retry }: { error: unknown; retry: () => void }) {
  return <ErrorPage error={error} retry={retry} home={{ href: "/", label: "Back to home" }} />;
}
