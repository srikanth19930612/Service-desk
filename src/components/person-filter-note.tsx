import Link from "next/link";

/** Phase 302: a list narrowed to one person's records (from "Still with this person"), and the way back. */
export function PersonFilterNote({ name, what, clearHref }: { name: string | null; what: string; clearHref: string }) {
  return (
    <div role="status" className="flex flex-wrap items-center gap-2 border-b border-sd-border bg-indigo-50 px-4 py-2 text-[0.8125rem] text-indigo-900 md:px-6">
      <span>
        Showing only {what} of <strong>{name ?? "someone no longer here"}</strong>.
      </span>
      <Link href={clearHref} className="text-indigo-700 underline hover:no-underline">
        Show everyone&apos;s
      </Link>
    </div>
  );
}
