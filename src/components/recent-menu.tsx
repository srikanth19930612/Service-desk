import { Clock3 } from "lucide-react";
import Link from "next/link";
import { recentTypeLabel, type RecentEntry } from "@/lib/recent";

/** Top-bar menu of the records the person opened most recently. */
export function RecentMenu({ items }: { items: RecentEntry[] }) {
  return (
    <details data-menu="recent" className="relative">
      <summary aria-label="Recent" title="Recent" className="flex h-8 w-8 cursor-pointer list-none items-center justify-center rounded text-slate-600 hover:bg-slate-100">
        <Clock3 className="h-[1.2rem] w-[1.2rem]" strokeWidth={1.75} aria-hidden />
      </summary>
      <div className="absolute right-0 z-50 mt-1 w-[min(22rem,calc(100vw-2rem))] rounded-md border border-sd-border bg-white p-2 shadow-lg">
        <div className="px-2 pb-1 text-xs font-semibold text-sd-muted">Recent</div>
        {items.length === 0 ? <p className="p-2 text-[0.8667rem] text-slate-500">Records you open show up here.</p> : null}
        <ul aria-label="Recently viewed" className="space-y-0.5">
          {items.map((i) => (
            <li key={i.href}>
              <Link href={i.href} className="block truncate rounded px-2 py-1 text-[0.8667rem] hover:bg-slate-50">
                <span className="mr-1 text-xs text-slate-500">{recentTypeLabel(i.type)}</span>
                {i.label}
              </Link>
            </li>
          ))}
        </ul>
      </div>
    </details>
  );
}
