"use client";

// Phase 392: what an unexpected error shows, in the console and the portal. The reference is the
// one the server writes beside the error in its log; the message itself is never shown.
import Link from "next/link";
import { useEffect } from "react";
import { StatusPage, statusAction, statusActionMain } from "@/components/status-page";

export function ErrorPage({ error, retry, home, full }: { error: unknown; retry: () => void; home: { href: string; label: string }; full?: boolean }) {
  useEffect(() => {
    console.error(error);
  }, [error]);
  const digest = error instanceof Error ? (error as Error & { digest?: string }).digest : undefined;
  return (
    <StatusPage
      full={full}
      title="Something went wrong"
      actions={
        <>
          <button type="button" onClick={() => retry()} className={statusActionMain}>
            Try again
          </button>
          <Link href={home.href} className={statusAction}>
            {home.label}
          </Link>
        </>
      }
    >
      <p role="alert">This page could not be shown. Try again; if it keeps happening, tell your IT team.</p>
      {digest ? (
        <p className="text-[0.8125rem]">
          Reference: <span className="font-mono text-sd-text">{digest}</span>
        </p>
      ) : null}
    </StatusPage>
  );
}
