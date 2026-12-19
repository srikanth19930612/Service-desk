"use client";

import { ErrorPage } from "@/components/error-page";

/** Everything outside the console's and the portal's own pages: their frames, approvals, the account page, sign-in. "/" sends each person to their own home. */
export default function RootError({ error, retry }: { error: unknown; retry: () => void }) {
  return <ErrorPage full error={error} retry={retry} home={{ href: "/", label: "Back to home" }} />;
}
