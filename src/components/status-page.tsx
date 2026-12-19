// Phase 392: the page shown in place of one that cannot be: an address that leads nowhere, or an
// unexpected error. Server-safe, so the pages of both kinds share it.
import Link from "next/link";
import type { ReactNode } from "react";
import { cx } from "@/components/ui";

export const statusAction =
  "inline-flex h-10 items-center justify-center rounded-[0.75rem] border border-sd-border bg-white px-4 text-[0.875rem] font-bold text-sd-text hover:border-sd-input hover:bg-slate-50";
export const statusActionMain = "inline-flex h-10 items-center justify-center rounded-[0.75rem] bg-indigo-600 px-4 text-[0.875rem] font-bold text-white hover:bg-indigo-700";

export function StatusPage({ title, children, actions, full = false }: { title: string; children: ReactNode; actions?: ReactNode; /** On its own, outside the console and the portal: fills the window and is the page's main part. */ full?: boolean }) {
  const Box = full ? "main" : "div";
  return (
    <Box data-status-page className={cx("flex flex-col items-center justify-center px-4 text-center", full ? "min-h-screen flex-1 bg-sd-canvas" : "min-h-[60vh]")}>
      <div className="w-full max-w-xl rounded-xl bg-white px-6 py-10 shadow-card sm:px-10">
        <h1 className="text-[1.625rem] font-extrabold leading-9 tracking-[-0.025em] text-sd-title">{title}</h1>
        <div className="mt-2 space-y-2 text-[0.9375rem] text-sd-muted">{children}</div>
        {actions ? <div className="mt-6 flex flex-wrap justify-center gap-2">{actions}</div> : null}
      </div>
    </Box>
  );
}

/** What an address that leads nowhere says, with ways on that fit the reader. */
export function NotFoundPage({ links, full }: { links: { href: string; label: string }[]; full?: boolean }) {
  return (
    <StatusPage
      full={full}
      title="We can't find this page"
      actions={links.map((l, i) => (
        <Link key={l.href} href={l.href} className={i === 0 ? statusActionMain : statusAction}>
          {l.label}
        </Link>
      ))}
    >
      <p>The address may be mistyped, or what was here has been deleted or moved, or is not open to you.</p>
    </StatusPage>
  );
}
