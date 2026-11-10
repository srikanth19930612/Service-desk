import { Clock3 } from "lucide-react";
import Link from "next/link";
import { recentTypeLabel, type RecentEntry } from "@/lib/recent";

/** Top-bar menu of the records the person opened most recently. */
export function RecentMenu({ items }: { items: RecentEntry[] }) {
  return (
    <details data-menu="recent" className="relative">
      <summary aria-label="Recent" title="Recent" className="flex h-10 w-10 cursor-pointer list-none items-center justify-center rounded-[0.75rem] bg-white text-sd-muted shadow-card hover:text-sd-title [&::-webkit-details-marker]:hidden">
        <Clock3 className="h-[1.125rem] w-[1.125rem]" strokeWidth={1.75} aria-hidden />
      </summary>
      <div className="absolute right-0 z-50 mt-1.5 w-[min(22rem,calc(100vw-2rem))] rounded-[0.875rem] border border-sd-border bg-white p-1.5 shadow-pop">
        <div className="px-2 pb-1 pt-1 text-[0.6875rem] font-medium uppercase tracking-[0.08em] text-sd-muted">Recent</div>
        {items.length === 0 ? <p className="p-2 text-[0.8667rem] text-slate-500">Records you open show up here.</p> : null}
        <ul aria-label="Recently viewed" className="space-y-0.5">
          {items.map((i) => (
            <li key={i.href}>
              <Link href={i.href} className="block truncate rounded-md px-2 py-1.5 text-[0.8125rem] hover:bg-slate-100">
                <span className="mr-1.5 text-xs text-sd-muted">{recentTypeLabel(i.type)}</span>
                {i.label}
              </Link>
            </li>
          ))}
        </ul>
      </div>
    </details>
  );
}
