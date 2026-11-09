"use client";

// The Setup frame: the tree of settings on the left and, over each page, a bar with the
// breadcrumb, a search and the current group's pages as tabs. The Setup home has neither.
import { Search } from "lucide-react";
import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { Suspense, useState, type ReactNode } from "react";
import { TreeScreen } from "@/components/screens";
import { TreePanel, type TreeNode } from "@/components/tree-panel";
import { cx } from "@/components/ui";
import { currentSetupLink, searchSetup, type SetupGroup } from "./nav";

const short = (l: { label: string; short?: string }) => l.short ?? l.label;

function SetupTree({ sections, pathname, type }: { sections: SetupGroup[]; pathname: string; type: string | null }) {
  const found = currentSetupLink(sections, pathname, type);
  // Only the group holding the current page starts unfolded.
  const nodes: TreeNode[] = sections.map((s) => ({
    key: s.title,
    label: s.title,
    open: s.title === found?.group.title,
    children: s.links.map((l) => ({ key: l.href, label: short(l), href: l.href, current: l.href === found?.link.href })),
  }));
  return <TreePanel label="Setup" title="Setup" nodes={nodes} searchLabel="Filter the Setup tree" phoneSummary={found ? `Setup: ${short(found.link)}` : "Setup"} currentStyle="bar" />;
}

function SetupTreeWithQuery({ sections, pathname }: { sections: SetupGroup[]; pathname: string }) {
  const type = useSearchParams().get("type");
  return <SetupTree sections={sections} pathname={pathname} type={type} />;
}

/** "Search in Setup" over the page: matching pages drop down under the box as links. */
function SetupSearch({ sections }: { sections: SetupGroup[] }) {
  const [q, setQ] = useState("");
  const [open, setOpen] = useState(false);
  const hits = q.trim() ? searchSetup(sections, q).flatMap((g) => g.links.map((l) => ({ ...l, group: g.title }))) : [];
  const close = () => {
    setQ("");
    setOpen(false);
  };
  return (
    <div
      className="relative w-full sm:ml-auto sm:w-64"
      onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget)) setOpen(false);
      }}
    >
      <input
        type="search"
        value={q}
        onChange={(e) => {
          setQ(e.target.value);
          setOpen(true);
        }}
        onFocus={() => setOpen(true)}
        onKeyDown={(e) => {
          if (e.key === "Escape") close();
        }}
        aria-label="Search in Setup"
        placeholder="Search in Setup"
        className="h-9 w-full rounded-[0.75rem] border border-sd-input bg-white pl-3 pr-8 text-[0.8125rem] text-sd-title placeholder:text-slate-400 focus:border-indigo-500 focus:outline-none focus:ring-3 focus:ring-indigo-500/15"
      />
      <Search className="pointer-events-none absolute right-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" aria-hidden />
      {open && q.trim() ? (
        <div className="absolute right-0 top-full z-40 mt-1.5 max-h-80 w-[min(22rem,calc(100vw-2rem))] overflow-y-auto rounded-[0.875rem] border border-sd-border bg-white p-1.5 shadow-pop">
          {hits.length ? (
            <ul>
              {hits.slice(0, 15).map((h) => (
                <li key={h.href}>
                  {/* Keeps the focus in the box while the link is pressed, so the list stays open until the click. */}
                  <Link href={h.href} onMouseDown={(e) => e.preventDefault()} onClick={close} className="flex min-h-8 w-full items-center justify-between gap-2 rounded-md px-2.5 py-1 text-left text-[0.8125rem] text-sd-title hover:bg-slate-100">
                    <span className="min-w-0">{short(h)}</span>
                    <span className="shrink-0 text-[0.8rem] text-sd-muted">{h.group}</span>
                  </Link>
                </li>
              ))}
            </ul>
          ) : (
            <p className="px-3 py-2 text-[0.8667rem] text-sd-muted">Nothing in Setup matches.</p>
          )}
        </div>
      ) : null}
    </div>
  );
}

/** The breadcrumb and the search on the first row; the current group's pages as tabs below. */
function SetupBar({ sections, pathname, type }: { sections: SetupGroup[]; pathname: string; type: string | null }) {
  const found = currentSetupLink(sections, pathname, type);
  const linkPath = found?.link.href.split("?")[0];
  return (
    <div>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2 px-4 pt-4 md:px-8">
        <nav aria-label="Breadcrumb" className="min-w-0 text-[0.8125rem] text-sd-muted">
          <Link href="/admin" className="hover:text-indigo-700 hover:underline">
            Setup
          </Link>
          {found ? (
            <>
              <span aria-hidden> / </span>
              <span>{found.group.title}</span>
              <span aria-hidden> / </span>
              <Link href={found.link.href} aria-current={pathname === linkPath ? "page" : undefined} className="hover:text-indigo-700 hover:underline">
                {short(found.link)}
              </Link>
            </>
          ) : null}
        </nav>
        <SetupSearch sections={sections} />
      </div>
      {found ? (
        // The grey rule sits on the wrapper and the scrolling strip overlaps it by 1px, so the
        // current tab's underline covers it without a vertical scrollbar.
        <div className="mt-1 border-b border-sd-border">
          <nav aria-label="Pages in this group" className="-mb-px flex gap-5 overflow-x-auto px-4 md:px-8">
            {found.group.links.map((l) => {
              const current = l.href === found.link.href;
              return (
                <Link
                  key={l.href}
                  href={l.href}
                  aria-current={current ? "page" : undefined}
                  className={cx(
                    "whitespace-nowrap border-b-2 py-2.5 text-[0.8125rem]",
                    current ? "border-indigo-600 font-bold text-indigo-700" : "border-transparent font-medium text-sd-muted hover:text-sd-title",
                  )}
                >
                  {short(l)}
                </Link>
              );
            })}
          </nav>
        </div>
      ) : null}
    </div>
  );
}

function SetupBarWithQuery({ sections, pathname }: { sections: SetupGroup[]; pathname: string }) {
  const type = useSearchParams().get("type");
  return <SetupBar sections={sections} pathname={pathname} type={type} />;
}

/**
 * Lays out every Setup page. The tree and the bar read ?type= (technicians or requesters)
 * inside their own Suspense boundaries; until it is known they work from the path alone. The
 * page itself stays outside both boundaries.
 */
export function SetupFrame({ sections, children }: { sections: SetupGroup[]; children: ReactNode }) {
  const pathname = usePathname();
  if (pathname === "/admin") {
    return <div>{children}</div>;
  }
  return (
    <TreeScreen
      tree={
        <Suspense fallback={<SetupTree sections={sections} pathname={pathname} type={null} />}>
          <SetupTreeWithQuery sections={sections} pathname={pathname} />
        </Suspense>
      }
    >
      <Suspense fallback={<SetupBar sections={sections} pathname={pathname} type={null} />}>
        <SetupBarWithQuery sections={sections} pathname={pathname} />
      </Suspense>
      <div className="p-4 md:px-8 md:py-6">{children}</div>
    </TreeScreen>
  );
}
