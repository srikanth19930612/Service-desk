import Link from "next/link";
import { recentTypeLabel, type RecentEntry } from "@/lib/recent";

/** Header menu of the records the person opened most recently. */
export function RecentMenu({ items }: { items: RecentEntry[] }) {
  return (
    <details className="relative">
      <summary className="cursor-pointer list-none rounded-md px-2 py-1.5 text-sm text-slate-600 hover:bg-slate-100">Recent</summary>
      <div className="absolute right-0 z-30 mt-1 w-[min(22rem,calc(100vw-2rem))] rounded-md border border-slate-200 bg-white p-2 shadow-lg">
        {items.length === 0 ? <p className="p-2 text-sm text-slate-500">Records you open show up here.</p> : null}
        <ul aria-label="Recently viewed" className="space-y-0.5">
          {items.map((i) => (
            <li key={i.href}>
              <Link href={i.href} className="block truncate rounded px-2 py-1 text-sm hover:bg-slate-50">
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
