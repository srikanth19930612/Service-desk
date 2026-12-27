"use client";

// The tree on the left of tree pages (asset types, CI types, Setup). Server pages pass plain
// data: icons are named by the keys of TREE_ICON below.
import {
  Archive,
  Bell,
  BookOpen,
  Box,
  Boxes,
  Bug,
  Building2,
  CalendarDays,
  ChevronDown,
  ChevronRight,
  ClipboardCheck,
  Clock,
  Component,
  Cpu,
  Database,
  FileText,
  Folder,
  FolderKanban,
  FolderOpen,
  Gauge,
  GitBranch,
  Globe,
  HardDrive,
  Headset,
  House,
  KeyRound,
  Laptop,
  Layers,
  LayoutGrid,
  Link2,
  List,
  ListChecks,
  Mail,
  Megaphone,
  Monitor,
  Network,
  Package,
  Palette,
  Plug,
  Printer,
  Puzzle,
  Receipt,
  Rocket,
  Router,
  ScanLine,
  ScrollText,
  Search,
  Server,
  Settings,
  Shield,
  ShoppingCart,
  Shuffle,
  SlidersHorizontal,
  Smartphone,
  Tag,
  Tags,
  Ticket,
  Truck,
  User,
  UserCog,
  Users,
  Workflow,
  Wrench,
  type LucideIcon,
} from "lucide-react";
import Link from "next/link";
import { useMemo, useState, type ReactNode } from "react";
import { cx } from "./ui";

/** Icon names a TreeNode may use. */
const TREE_ICON: Record<string, LucideIcon> = {
  all: LayoutGrid,
  archive: Archive,
  bell: Bell,
  book: BookOpen,
  box: Box,
  boxes: Boxes,
  bug: Bug,
  building: Building2,
  calendar: CalendarDays,
  checklist: ListChecks,
  clipboard: ClipboardCheck,
  clock: Clock,
  component: Component,
  cpu: Cpu,
  database: Database,
  file: FileText,
  folder: Folder,
  "folder-open": FolderOpen,
  gauge: Gauge,
  globe: Globe,
  "hard-drive": HardDrive,
  headset: Headset,
  home: House,
  key: KeyRound,
  laptop: Laptop,
  layers: Layers,
  link: Link2,
  list: List,
  mail: Mail,
  megaphone: Megaphone,
  monitor: Monitor,
  network: Network,
  package: Package,
  palette: Palette,
  plug: Plug,
  printer: Printer,
  project: FolderKanban,
  puzzle: Puzzle,
  receipt: Receipt,
  release: Rocket,
  router: Router,
  scan: ScanLine,
  scroll: ScrollText,
  server: Server,
  settings: Settings,
  shield: Shield,
  cart: ShoppingCart,
  change: Shuffle,
  sliders: SlidersHorizontal,
  smartphone: Smartphone,
  tag: Tag,
  tags: Tags,
  ticket: Ticket,
  truck: Truck,
  user: User,
  "user-cog": UserCog,
  users: Users,
  version: GitBranch,
  workflow: Workflow,
  wrench: Wrench,
};

/** Phase 362: one of the tree's icons by its name, for a heading that names a node of the tree (the catalog's panels). Nothing for a name the set lacks. */
export function TreeIcon({ name, className }: { name: string; className?: string }) {
  const Icon = Object.hasOwn(TREE_ICON, name) ? TREE_ICON[name] : undefined;
  return Icon ? <Icon className={className} aria-hidden /> : null;
}

export type TreeNode = {
  key: string;
  label: string;
  href?: string;
  /** Shown at the right of the row, inside the link. */
  count?: number | string;
  /** A key of TREE_ICON, for example "monitor" or "users". */
  icon?: string;
  current?: boolean;
  /** Children start unfolded. A folded node's children are hidden, also from the tests. */
  open?: boolean;
  children?: TreeNode[];
};

type Shown = { node: TreeNode; children: Shown[]; reveal: boolean };

/**
 * Phase 407: what "Expand all" or "Collapse all" asked for. `gen` counts the presses: the
 * branches are uncontrolled <details>, so each press draws them again with the new `open`.
 */
type Fold = { open: boolean; gen: number };

/** The key of the node marked current, anywhere in the tree ("" when none is). */
function currentKeyOf(nodes: TreeNode[]): string {
  for (const node of nodes) {
    if (node.current) return node.key;
    const below = currentKeyOf(node.children ?? []);
    if (below) return below;
  }
  return "";
}

/** Whether any node has children: a flat tree has nothing to expand. */
function hasBranch(nodes: TreeNode[]): boolean {
  return nodes.some((n) => (n.children?.length ?? 0) > 0);
}

/**
 * The nodes to show for a search: matches and their ancestors, the ancestors unfolded. A
 * matching node keeps all its children (folded) when none of them matches by itself.
 */
function shownNodes(nodes: TreeNode[], query: string): Shown[] {
  const out: Shown[] = [];
  for (const node of nodes) {
    const kids = shownNodes(node.children ?? [], query);
    const hit = !query || node.label.toLowerCase().includes(query);
    if (!hit && !kids.length) continue;
    const children = query && hit && !kids.length ? shownNodes(node.children ?? [], "") : kids;
    out.push({ node, children, reveal: Boolean(query) && kids.length > 0 });
  }
  return out;
}

function TreeList({ items, depth, currentStyle, fold }: { items: Shown[]; depth: number; currentStyle: "bold" | "bar"; fold: Fold | null }) {
  return (
    <ul>
      {items.map((item) => (
        <TreeItem key={item.node.key} item={item} depth={depth} currentStyle={currentStyle} fold={fold} />
      ))}
    </ul>
  );
}

function TreeItem({ item, depth, currentStyle, fold }: { item: Shown; depth: number; currentStyle: "bold" | "bar"; fold: Fold | null }) {
  const { node } = item;
  const row = cx(
    "mx-2 flex h-9 items-center gap-1.5 rounded-md pr-2 text-[0.8125rem] font-medium",
    !node.current
      ? "text-sd-text hover:bg-indigo-50/60"
      : currentStyle === "bold"
        ? "font-bold text-sd-title hover:bg-indigo-50/60"
        : "bg-indigo-50 font-bold text-indigo-700",
  );
  // 16px per level.
  const indent = { paddingLeft: 8 + depth * 16 };
  const Icon = node.icon ? TREE_ICON[node.icon] : undefined;
  const content = (
    <>
      {Icon ? <Icon className="h-4 w-4 shrink-0 text-slate-500" aria-hidden data-icon={node.icon} /> : null}
      <span className="min-w-0 flex-1 truncate">{node.label}</span>
      {node.count !== undefined && node.count !== "" ? <span className="shrink-0 text-[0.75rem] font-normal tabular-nums text-sd-muted">{node.count}</span> : null}
    </>
  );
  const label = node.href ? (
    <Link href={node.href} aria-current={node.current ? "page" : undefined} className="flex h-full min-w-0 flex-1 items-center gap-1.5">
      {content}
    </Link>
  ) : (
    <span className="flex h-full min-w-0 flex-1 items-center gap-1.5">{content}</span>
  );
  if (!item.children.length) {
    return (
      <li>
        <div className={row} style={indent}>
          <span className="w-3.5 shrink-0" aria-hidden />
          {label}
        </div>
      </li>
    );
  }
  return (
    <li>
      {/* A link inside the summary navigates; a click anywhere else on the row folds or unfolds it. */}
      {/* Phase 407: no press of Expand all or Collapse all leaves the folding as it always was. */}
      <details key={fold?.gen ?? 0} open={fold ? fold.open || item.reveal : item.reveal || Boolean(node.open)}>
        <summary className={cx(row, "cursor-pointer list-none")} style={indent}>
          <ChevronRight className="h-3.5 w-3.5 shrink-0 text-slate-500 [details[open]>summary>&]:rotate-90" aria-hidden />
          {label}
        </summary>
        <TreeList items={item.children} depth={depth + 1} currentStyle={currentStyle} fold={fold} />
      </details>
    </li>
  );
}

/**
 * A tree of links in one <nav>: a fold-out copy for phones and tablets first (Phase 508: beside the
 * module menu, a tablet had two menus and 185 px left for the page), then the desktop copy
 * (with the optional title and search) last, so tests can take the desktop link with .last().
 */
export function TreePanel({
  label,
  title,
  nodes,
  searchLabel,
  phoneSummary,
  currentStyle,
  expandAll = false,
  actions,
}: {
  /** The nav's accessible name, for example "Asset types". */
  label: string;
  /** A heading line over the desktop tree (Setup). */
  title?: string;
  nodes: TreeNode[];
  /** Adds a search box that narrows the tree; this is its accessible name. */
  searchLabel?: string;
  /** The phone fold-out's summary, for example "Browse by type". */
  phoneSummary: string;
  /** "bold" marks the current row in bold; "bar" lifts it onto a white chip. */
  currentStyle: "bold" | "bar";
  /**
   * Phase 407: adds "Expand all" and "Collapse all" over the tree (both the phone and the desktop
   * copy). Off unless set; a tree with no branches shows neither button. Until one is pressed the
   * tree folds as it always did.
   */
  expandAll?: boolean;
  /** Phase 407: links or buttons shown over the tree, at the right of that line (drawn in both copies). */
  actions?: ReactNode;
}) {
  const [query, setQuery] = useState("");
  const [fold, setFold] = useState<Fold | null>(null);
  const all = useMemo(() => shownNodes(nodes, ""), [nodes]);
  const q = query.trim().toLowerCase();
  const found = useMemo(() => (q ? shownNodes(nodes, q) : all), [nodes, q, all]);
  // "Collapse all" lasts until another row is opened: the new current row must not stay hidden
  // in a folded branch. "Expand all" stays, since it hides nothing.
  const current = useMemo(() => currentKeyOf(nodes), [nodes]);
  const [foldedAt, setFoldedAt] = useState(current);
  if (foldedAt !== current) {
    setFoldedAt(current);
    if (fold && !fold.open) setFold(null);
  }
  const press = (open: boolean) => setFold((was) => ({ open, gen: (was?.gen ?? 0) + 1 }));
  const foldable = expandAll && hasBranch(nodes);
  const foldButton = "rounded text-[0.75rem] font-medium text-indigo-700 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-500";
  const tools =
    foldable || actions ? (
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 px-4 pb-1.5" data-tree-tools>
        {foldable ? (
          <div role="group" aria-label={`${label}: expand or collapse`} className="flex items-center gap-3">
            <button type="button" className={foldButton} onClick={() => press(true)}>
              Expand all
            </button>
            <button type="button" className={foldButton} onClick={() => press(false)}>
              Collapse all
            </button>
          </div>
        ) : null}
        {actions ? <div className="ml-auto flex items-center gap-2">{actions}</div> : null}
      </div>
    ) : null;
  return (
    <nav aria-label={label}>
      <details className="lg:hidden">
        <summary className="flex h-10 cursor-pointer list-none items-center justify-between px-4 text-[0.8667rem] font-medium text-sd-text">
          {phoneSummary}
          <ChevronDown className="h-4 w-4 text-slate-500 [details[open]>summary>&]:rotate-180" aria-hidden />
        </summary>
        <div className="pb-2">
          {tools}
          <TreeList items={all} depth={0} currentStyle={currentStyle} fold={fold} />
        </div>
      </details>
      <div className="hidden py-2 lg:block">
        {title ? <p className="px-4 pb-2 pt-2 text-[1.0625rem] font-extrabold tracking-[-0.015em] text-sd-title">{title}</p> : null}
        {searchLabel ? (
          <div className="px-3 pb-2">
            <div className="relative">
              <input
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Escape") setQuery("");
                }}
                aria-label={searchLabel}
                placeholder="Search"
                className="h-9 w-full rounded-md border border-sd-input bg-white pl-3 pr-8 text-[0.8125rem] text-sd-title placeholder:text-slate-400 focus:border-indigo-500 focus:outline-none focus:ring-3 focus:ring-indigo-500/15"
              />
              <Search className="pointer-events-none absolute right-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" aria-hidden />
            </div>
          </div>
        ) : null}
        {tools}
        <TreeList items={found} depth={0} currentStyle={currentStyle} fold={fold} />
        {q && !found.length ? <p className="px-4 py-2 text-[0.8667rem] text-sd-muted">No matches.</p> : null}
      </div>
    </nav>
  );
}
