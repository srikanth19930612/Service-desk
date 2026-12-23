import Link from "next/link";

/**
 * Phase 409: a list narrowed to one board column (the board's "See all N in the list"), and the
 * way back to the whole view. Beside PersonFilterNote, which it looks like.
 */
export function ColumnFilterNote({ what, value, clearHref }: { what: string; value: string; clearHref: string }) {
  return (
    <div role="status" className="flex flex-wrap items-center gap-2 border-b border-sd-border bg-indigo-50 px-4 py-2 text-[0.8125rem] text-indigo-900 md:px-6">
      <span>
        Showing only {what} <strong>{value}</strong>.
      </span>
      <Link href={clearHref} className="text-indigo-700 underline hover:no-underline">
        Show the whole view
      </Link>
    </div>
  );
}
