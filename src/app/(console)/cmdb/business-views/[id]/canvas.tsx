"use client";

import { ChevronDown, Maximize, Minus, MoreVertical, Plus, X } from "lucide-react";
import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState, type KeyboardEvent, type PointerEvent, type ReactNode } from "react";
import { ConfirmButton } from "@/components/action-form";
import { CloseMessage, messageTimeoutMs } from "@/components/message-stay";
import { Button, cx, listToolButton, menuItem, Table, Td } from "@/components/ui";
import { bounds, edgeLine, layoutGraph, MAX_VIEW_CIS, NODE_H, NODE_W, VIEW_LAYOUTS, visibleGraph, type Point, type ViewEdge, type ViewLayout } from "@/lib/cmdb/business-view-graph";
import type { ViewCi } from "@/lib/cmdb/business-views";
import { ciPanelAction, deleteBusinessViewAction, neighboursAction, saveLayoutAction, type CiPanel } from "../actions";
import { AddRelationshipForm, CiPanelBody, downloadPng, exportName, type RelationshipChoice } from "./canvas-parts";

type Camera = { fit: true } | { fit: false; k: number; tx: number; ty: number };
type Box = { x: number; y: number; width: number; height: number };
type Panel = { kind: "ci"; id: string; data?: CiPanel | { error: string } } | { kind: "details" };
type Drag = { kind: "node"; id: string; x0: number; y0: number; px: number; py: number; moved: boolean } | { kind: "pan"; x0: number; y0: number; k: number; tx: number; ty: number; moved: boolean };

const MIN_K = 0.2;
const MAX_K = 2.5;
const clampK = (k: number) => Math.min(MAX_K, Math.max(MIN_K, k));
const short = (s: string, n = 22) => (s.length > n ? `${s.slice(0, n - 1)}…` : s);

/** The whole diagram in view; when that would make it too small to read (a phone), the base CI centred at half size. */
function fitCamera(box: Box, size: { w: number; h: number }, base: Point) {
  const k = clampK(Math.min(1.1, size.w / box.width, size.h / box.height));
  if (k < 0.5) return { k: 0.5, tx: size.w / 2 - base.x * 0.5, ty: size.h / 2 - base.y * 0.5 };
  return { k, tx: (size.w - box.width * k) / 2 - box.x * k, ty: (size.h - box.height * k) / 2 - box.y * k };
}

const activate = (e: KeyboardEvent, run: () => void) => {
  if (e.key === "Enter" || e.key === " ") {
    e.preventDefault();
    e.stopPropagation();
    run();
  }
};

/** The business view canvas: the diagram, its toolbar, the side panel and the Add Relationship dialog. */
export function BusinessViewCanvas({
  view,
  views,
  cis: initialCis,
  adjacency: initialAdjacency,
  canManage,
  relationshipTypes,
  details,
}: {
  view: { id: string; name: string; baseCiId: string; layout: ViewLayout; expanded: string[]; positions: Record<string, Point> };
  views: { id: string; name: string }[];
  cis: ViewCi[];
  adjacency: Record<string, ViewEdge[]>;
  canManage: boolean;
  relationshipTypes: RelationshipChoice[];
  details: ReactNode;
}) {
  const [layout, setLayout] = useState<ViewLayout>(view.layout);
  const [expanded, setExpanded] = useState<string[]>(view.expanded);
  const [positions, setPositions] = useState<Record<string, Point>>(view.positions);
  const [adjacency, setAdjacency] = useState<Record<string, ViewEdge[]>>(initialAdjacency);
  const [cis, setCis] = useState<Record<string, ViewCi>>(() => Object.fromEntries(initialCis.map((c) => [c.id, c])));
  const [dirty, setDirty] = useState(false);
  const [camera, setCamera] = useState<Camera>({ fit: true });
  const [size, setSize] = useState({ w: 960, h: 560 });
  const [message, setMessage] = useState<{ text: string; error?: boolean } | null>(null);
  const [loading, setLoading] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [panel, setPanel] = useState<Panel | null>(null);
  const [addFor, setAddFor] = useState<string | null>(null);
  const wrap = useRef<HTMLDivElement>(null);
  const svg = useRef<SVGSVGElement>(null);
  const diagram = useRef<SVGGElement>(null);
  const dialog = useRef<HTMLDialogElement>(null);
  const drag = useRef<Drag | null>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  /** Opens the side panel and moves focus to its heading once drawn. */
  const showPanel = (next: Panel) => {
    setPanel(next);
    setTimeout(() => heading.current?.focus(), 0);
  };

  const open = useMemo(() => new Set(expanded), [expanded]);
  const graph = useMemo(() => visibleGraph(view.baseCiId, open, (id) => adjacency[id]), [view.baseCiId, open, adjacency]);
  const pos = useMemo(() => layoutGraph(graph, layout, positions), [graph, layout, positions]);
  const box = useMemo(() => bounds(pos.values(), 48), [pos]);
  const basePoint = useMemo(() => pos.get(view.baseCiId) ?? { x: 0, y: 0 }, [pos, view.baseCiId]);
  const cam = camera.fit ? fitCamera(box, size, basePoint) : camera;
  const nameOf = (id: string) => cis[id]?.name ?? "CI";

  useEffect(() => {
    const el = wrap.current;
    if (!el) return;
    const ro = new ResizeObserver(([entry]) => setSize({ w: Math.max(240, entry.contentRect.width), h: Math.max(240, entry.contentRect.height) }));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const zoomAt = useCallback(
    (factor: number, cx0?: number, cy0?: number) => {
      setCamera((prev) => {
        const c = prev.fit ? fitCamera(box, size, basePoint) : prev;
        const k = clampK(c.k * factor);
        const px = cx0 ?? size.w / 2;
        const py = cy0 ?? size.h / 2;
        return { fit: false, k, tx: px - ((px - c.tx) * k) / c.k, ty: py - ((py - c.ty) * k) / c.k };
      });
    },
    [box, size, basePoint],
  );

  // Ctrl (or Cmd) and the wheel zoom; the wheel alone keeps scrolling the page.
  useEffect(() => {
    const el = svg.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      if (!e.ctrlKey && !e.metaKey) return;
      e.preventDefault();
      const r = el.getBoundingClientRect();
      zoomAt(e.deltaY < 0 ? 1.15 : 1 / 1.15, e.clientX - r.left, e.clientY - r.top);
    };
    el.addEventListener("wheel", onWheel, { passive: false });
    return () => el.removeEventListener("wheel", onWheel);
  }, [zoomAt]);

  // Messages go after a few seconds so they do not hide CIs; errors stay until the next one.
  useEffect(() => {
    if (!message || message.error) return;
    // Phase 359: the person's Message duration (My account); null keeps it until they close it.
    const stay = messageTimeoutMs(6000);
    if (stay === null) return;
    const t = setTimeout(() => setMessage(null), stay);
    return () => clearTimeout(t);
  }, [message]);

  useEffect(() => {
    if (!dirty) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);

  const changed = () => {
    if (canManage) setDirty(true);
  };

  const merge = useCallback((ids: string[], r: { edges: Record<string, ViewEdge[]>; cis: ViewCi[] }) => {
    // A CI the server did not return (gone, or out of reach) gets no relationships, so it is not asked for again.
    setAdjacency((a) => ({ ...a, ...Object.fromEntries(ids.map((id) => [id, r.edges[id] ?? []])) }));
    setCis((c) => ({ ...c, ...Object.fromEntries(r.cis.map((x) => [x.id, x])) }));
  }, []);

  const load = async (ids: string[]) => {
    const r = await neighboursAction(view.id, ids);
    if ("error" in r) {
      setMessage({ text: r.error, error: true });
      return false;
    }
    merge(ids, r);
    return true;
  };

  // A CI saved as expanded comes into sight when a CI before it is expanded: load its relationships too.
  const missing = useMemo(() => graph.nodes.filter((id) => open.has(id) && !adjacency[id]), [graph, open, adjacency]);
  useEffect(() => {
    if (!missing.length) return;
    let stale = false;
    // The server answers for 50 CIs at a time; the rest load on the next round.
    const batch = missing.slice(0, 50);
    void neighboursAction(view.id, batch).then((r) => {
      if (!stale && !("error" in r)) merge(batch, r);
    });
    return () => {
      stale = true;
    };
  }, [missing, view.id, merge]);

  const toggle = async (id: string) => {
    if (id === view.baseCiId) return;
    if (open.has(id)) {
      setExpanded((e) => e.filter((x) => x !== id));
      setMessage({ text: `Relationships of ${nameOf(id)} hidden.` });
      changed();
      return;
    }
    if (!adjacency[id]) {
      setLoading(id);
      const ok = await load([id]);
      setLoading(null);
      if (!ok) return;
    }
    setExpanded((e) => [...e, id]);
    setMessage({ text: `Showing the relationships of ${nameOf(id)}.` });
    changed();
  };

  const openCi = async (id: string) => {
    showPanel({ kind: "ci", id });
    const data = await ciPanelAction(view.id, id);
    setPanel((p) => (p?.kind === "ci" && p.id === id ? { kind: "ci", id, data } : p));
  };

  const openAdd = (id: string) => {
    setAddFor(id);
    dialog.current?.showModal();
  };

  /** Pins every shown CI where it is, so moving one leaves the others in place. */
  const pinAll = (extra: Record<string, Point> = {}) => setPositions((p) => ({ ...p, ...Object.fromEntries([...pos].map(([id, at]) => [id, { x: Math.round(at.x), y: Math.round(at.y) }])), ...extra }));

  const onNodeDown = (e: PointerEvent<SVGGElement>, id: string) => {
    if (e.button !== 0) return;
    e.stopPropagation();
    const at = pos.get(id)!;
    drag.current = { kind: "node", id, x0: e.clientX, y0: e.clientY, px: at.x, py: at.y, moved: false };
    e.currentTarget.setPointerCapture(e.pointerId);
  };

  const onBackgroundDown = (e: PointerEvent<SVGRectElement>) => {
    if (e.button !== 0) return;
    drag.current = { kind: "pan", x0: e.clientX, y0: e.clientY, k: cam.k, tx: cam.tx, ty: cam.ty, moved: false };
    e.currentTarget.setPointerCapture(e.pointerId);
  };

  const onMove = (e: PointerEvent) => {
    const d = drag.current;
    if (!d) return;
    const dx = e.clientX - d.x0;
    const dy = e.clientY - d.y0;
    if (!d.moved && Math.hypot(dx, dy) < 4) return;
    if (d.kind === "pan") {
      d.moved = true;
      setCamera({ fit: false, k: d.k, tx: d.tx + dx, ty: d.ty + dy });
      return;
    }
    // CIs are moved by hand in the free layout only.
    if (layout !== "FREE") return;
    if (!d.moved) pinAll();
    d.moved = true;
    setPositions((p) => ({ ...p, [d.id]: { x: Math.round(d.px + dx / cam.k), y: Math.round(d.py + dy / cam.k) } }));
    changed();
  };

  const onUp = () => {
    const d = drag.current;
    drag.current = null;
    if (d?.kind === "node" && !d.moved) void openCi(d.id);
  };

  const onNodeKey = (e: KeyboardEvent<SVGGElement>, id: string) => {
    activate(e, () => void openCi(id));
    const step = e.shiftKey ? 64 : 16;
    const moves: Record<string, [number, number]> = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] };
    const move = moves[e.key];
    if (move && layout === "FREE") {
      e.preventDefault();
      const at = pos.get(id)!;
      pinAll({ [id]: { x: Math.round(at.x + move[0]), y: Math.round(at.y + move[1]) } });
      changed();
    }
  };

  const chooseLayout = (next: ViewLayout) => {
    if (next === layout) return;
    setLayout(next);
    setCamera({ fit: true });
    changed();
  };

  const save = async () => {
    setSaving(true);
    const shown = graph.nodes;
    const placed = layout === "FREE" ? Object.fromEntries(shown.map((id) => [id, { x: Math.round(pos.get(id)!.x), y: Math.round(pos.get(id)!.y) }])) : Object.fromEntries(shown.filter((id) => positions[id]).map((id) => [id, positions[id]]));
    const r = await saveLayoutAction(view.id, { layout, expanded: expanded.filter((id) => shown.includes(id)), positions: placed, shown });
    setSaving(false);
    if (r?.error) {
      setMessage({ text: r.error, error: true });
      return;
    }
    setPositions((p) => ({ ...p, ...placed }));
    setDirty(false);
    setMessage({ text: "Business view saved." });
  };

  const discard = () => {
    setLayout(view.layout);
    setExpanded(view.expanded);
    setPositions(view.positions);
    setCamera({ fit: true });
    setDirty(false);
    setMessage({ text: "Changes discarded." });
  };

  /** In-page links leave without the browser's own warning, so they ask while there are unsaved changes. */
  const guard = (e: { preventDefault: () => void }) => {
    if (dirty && !window.confirm("Leave without saving your changes to this view?")) e.preventDefault();
  };

  const closeMenu = (el: Element) => {
    const d = el.closest("details");
    if (d) d.open = false;
  };

  const exportPng = async () => {
    if (!diagram.current || !wrap.current) return;
    try {
      await downloadPng(diagram.current, box, getComputedStyle(wrap.current).backgroundColor, exportName(view.name, "png"));
      setMessage({ text: "PNG downloaded." });
    } catch {
      setMessage({ text: "The picture could not be made in this browser.", error: true });
    }
  };

  const added = async (r: { message?: string; changed?: string[] }) => {
    const source = addFor;
    dialog.current?.close();
    if (!source) return;
    // Reload the relationships of every changed CI already loaded, and show the source's.
    const reload = [...new Set([source, ...(r.changed ?? []).filter((id) => adjacency[id])])];
    if (await load(reload)) {
      if (source !== view.baseCiId && !open.has(source)) setExpanded((e) => [...e, source]);
      changed();
    }
    setMessage({ text: r.message ?? "Relationship added." });
  };

  const transform = `translate(${cam.tx} ${cam.ty}) scale(${cam.k})`;
  const selected = panel?.kind === "ci" ? panel.id : null;
  const rows = graph.edges
    .map((e) => ({ id: e.id, from: nameOf(e.fromId), label: e.label, to: nameOf(e.toId) }))
    .sort((a, b) => a.from.localeCompare(b.from) || a.label.localeCompare(b.label) || a.to.localeCompare(b.to));

  return (
    <div className="flex flex-col rounded-xl bg-white shadow-card">
      <div className="flex flex-wrap items-center gap-2 border-b border-sd-border px-4 py-2.5">
        <details data-menu="views" className="relative">
          <summary className="flex cursor-pointer list-none items-center gap-1.5 rounded-md px-1.5 py-0.5 hover:bg-slate-100 [&::-webkit-details-marker]:hidden">
            <h1 className="text-[1.25rem] font-semibold text-sd-title">{view.name}</h1>
            <ChevronDown className="h-4 w-4 text-slate-500" aria-hidden />
            <span className="sr-only">Other business views</span>
          </summary>
          <nav aria-label="Business views" className="absolute left-0 z-40 mt-1.5 max-h-80 w-72 overflow-auto rounded-[0.875rem] border border-sd-border bg-white p-1.5 shadow-pop">
            {views.map((v) => (
              <Link key={v.id} href={`/cmdb/business-views/${v.id}`} onClick={guard} aria-current={v.id === view.id ? "page" : undefined} className={cx(menuItem, v.id === view.id && "bg-indigo-50 text-indigo-700")}>
                {v.name}
              </Link>
            ))}
          </nav>
        </details>
        <div className="ml-auto flex flex-wrap items-center gap-2">
          <div role="radiogroup" aria-label="Layout" className="inline-flex h-8 overflow-hidden rounded-[0.625rem] border border-sd-border bg-white text-[0.8125rem] font-semibold">
            {VIEW_LAYOUTS.map((l, i) => (
              <button
                key={l.value}
                type="button"
                role="radio"
                aria-checked={layout === l.value}
                onClick={() => chooseLayout(l.value)}
                className={cx("px-2.5", i > 0 && "border-l border-sd-border", layout === l.value ? "bg-indigo-50 text-indigo-700" : "text-sd-text hover:bg-slate-50")}
              >
                {l.label}
              </button>
            ))}
          </div>
          <div className="inline-flex items-center gap-1">
            <button type="button" onClick={() => zoomAt(1 / 1.25)} aria-label="Zoom out" title="Zoom out" className={cx(listToolButton, "px-2")}>
              <Minus className="h-4 w-4" aria-hidden />
            </button>
            <span className="w-11 text-center text-[0.8125rem] tabular-nums text-sd-muted" aria-label="Zoom level">
              {Math.round(cam.k * 100)}%
            </span>
            <button type="button" onClick={() => zoomAt(1.25)} aria-label="Zoom in" title="Zoom in" className={cx(listToolButton, "px-2")}>
              <Plus className="h-4 w-4" aria-hidden />
            </button>
            <button type="button" onClick={() => setCamera({ fit: true })} aria-label="Fit the diagram" title="Fit the diagram" className={cx(listToolButton, "px-2")}>
              <Maximize className="h-4 w-4" aria-hidden />
            </button>
          </div>
          <details data-menu="view-actions" className="relative">
            <summary aria-label="More actions" title="More actions" className={cx(listToolButton, "cursor-pointer list-none px-2 [&::-webkit-details-marker]:hidden")}>
              <MoreVertical className="h-4 w-4" aria-hidden />
            </summary>
            <div className="absolute right-0 z-40 mt-1.5 w-60 rounded-[0.875rem] border border-sd-border bg-white p-1.5 shadow-pop">
              <button
                type="button"
                className={menuItem}
                onClick={(e) => {
                  closeMenu(e.currentTarget);
                  showPanel({ kind: "details" });
                }}
              >
                Business view details
              </button>
              <a href={`/cmdb/business-views/${view.id}/export`} download className={menuItem} onClick={(e) => closeMenu(e.currentTarget)}>
                Export CSV (as saved)
              </a>
              <button
                type="button"
                className={menuItem}
                onClick={(e) => {
                  closeMenu(e.currentTarget);
                  void exportPng();
                }}
              >
                Export PNG
              </button>
              {canManage ? (
                <>
                  <Link href={`/cmdb/business-views/${view.id}/edit`} onClick={guard} className={menuItem}>
                    Edit name and description
                  </Link>
                  <ConfirmButton action={deleteBusinessViewAction.bind(null, view.id)} label="Delete" variant="menu" confirm="Delete this business view? The CIs and their relationships stay." />
                </>
              ) : null}
            </div>
          </details>
          {canManage ? (
            <>
              {dirty ? (
                <button type="button" onClick={discard} className={listToolButton}>
                  Discard changes
                </button>
              ) : null}
              <Button type="button" onClick={() => void save()} disabled={saving || !dirty}>
                {saving ? "Saving…" : "Save"}
              </Button>
            </>
          ) : null}
          <Link
            href="/cmdb/business-views"
            className={listToolButton}
            onClick={guard}
          >
            Close
          </Link>
        </div>
      </div>

      <div ref={wrap} className="relative h-[min(70vh,44rem)] min-h-80 overflow-hidden bg-sd-panel">
        <svg
          ref={svg}
          className="block h-full w-full touch-none select-none"
          role="group"
          aria-label={`Diagram of ${view.name}`}
          onPointerMove={onMove}
          onPointerUp={onUp}
          onPointerCancel={onUp}
        >
          <rect width="100%" height="100%" className="cursor-grab fill-transparent active:cursor-grabbing" onPointerDown={onBackgroundDown} data-item="canvas-background" />
          <g ref={diagram} transform={transform}>
            <defs>
              <marker id="bv-arrow" viewBox="0 0 10 10" refX="10" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
                <path d="M 0 0 L 10 5 L 0 10 z" className="fill-slate-400" />
              </marker>
            </defs>
            {graph.edges.map((e) => {
              const a = pos.get(e.fromId);
              const b = pos.get(e.toId);
              if (!a || !b) return null;
              const l = edgeLine(a, b);
              return (
                <g key={e.id} data-edge={`${nameOf(e.fromId)} ${e.label} ${nameOf(e.toId)}`}>
                  <line x1={l.x1} y1={l.y1} x2={l.x2} y2={l.y2} className="stroke-slate-400" strokeWidth={1.5} markerEnd="url(#bv-arrow)" />
                  <text x={l.mx} y={l.my - 5} textAnchor="middle" fontSize={12} className="fill-sd-muted stroke-sd-panel" strokeWidth={4} paintOrder="stroke" strokeLinejoin="round">
                    {e.label}
                  </text>
                </g>
              );
            })}
            {graph.nodes.map((id) => {
              const c = cis[id];
              const at = pos.get(id)!;
              const base = id === view.baseCiId;
              const isOpen = open.has(id);
              const count = c?.relationships ?? 0;
              const name = c?.name ?? "CI";
              return (
                <g key={id} transform={`translate(${at.x - NODE_W / 2} ${at.y - NODE_H / 2})`} className="group" data-ci={name}>
                  <g
                    role="button"
                    tabIndex={0}
                    aria-label={`${name}, ${c?.type ?? "CI"}${base ? ", the base CI" : ""}`}
                    onPointerDown={(e) => onNodeDown(e, id)}
                    onKeyDown={(e) => onNodeKey(e, id)}
                    className={cx("group/node outline-none", layout === "FREE" ? "cursor-grab" : "cursor-pointer")}
                  >
                    <title>{`${name} · ${c?.type ?? ""} · ${c?.state ?? ""}`}</title>
                    <rect
                      width={NODE_W}
                      height={NODE_H}
                      rx={10}
                      strokeWidth={base || selected === id ? 2 : 1}
                      strokeDasharray={c?.endOfLife ? "5 3" : undefined}
                      className={base ? "fill-indigo-50 stroke-indigo-500" : selected === id ? "fill-sd-surface stroke-indigo-500" : "fill-sd-surface stroke-sd-input"}
                    />
                    <rect x={-3} y={-3} width={NODE_W + 6} height={NODE_H + 6} rx={12} className="fill-none stroke-indigo-500 opacity-0 group-focus-visible/node:opacity-100" strokeWidth={2} data-export="skip" />
                    <circle cx={14} cy={NODE_H / 2} r={4.5} style={{ fill: c?.stateColor ?? "#94a3b8" }} />
                    <text x={26} y={23} fontSize={13.5} fontWeight={600} className={base ? "fill-indigo-900" : "fill-sd-title"}>
                      {short(name, 23)}
                    </text>
                    <text x={26} y={41} fontSize={11.5} className={base ? "fill-indigo-700" : "fill-sd-muted"}>
                      {short(c?.endOfLife ? `${c.type} · end of life` : (c?.type ?? ""), 28)}
                    </text>
                  </g>
                  {!base && count > 0 ? (
                    <g
                      role="button"
                      tabIndex={0}
                      aria-label={isOpen ? `Hide the relationships of ${name}` : `Show the relationships of ${name} (${count})`}
                      aria-expanded={isOpen}
                      transform={`translate(${NODE_W} ${NODE_H / 2})`}
                      onPointerDown={(e) => e.stopPropagation()}
                      onClick={() => void toggle(id)}
                      onKeyDown={(e) => activate(e, () => void toggle(id))}
                      className="group/t cursor-pointer outline-none"
                      data-export="skip"
                    >
                      <circle r={11} strokeWidth={1.5} className={cx("fill-sd-surface", isOpen ? "stroke-indigo-500" : "stroke-slate-400", "group-hover/t:stroke-indigo-600 group-focus-visible/t:stroke-indigo-600")} />
                      <circle r={14} className="fill-none stroke-indigo-500 opacity-0 group-focus-visible/t:opacity-100" strokeWidth={2} />
                      <text textAnchor="middle" dominantBaseline="central" fontSize={isOpen ? 14 : 10} fontWeight={600} className="fill-sd-text">
                        {loading === id ? "…" : isOpen ? "−" : count > 99 ? "99+" : count}
                      </text>
                    </g>
                  ) : null}
                  {canManage && c?.editable ? (
                    <g
                      role="button"
                      tabIndex={0}
                      aria-label={`Add a relationship to ${name}`}
                      transform={`translate(${NODE_W - 12} -10)`}
                      onPointerDown={(e) => e.stopPropagation()}
                      onClick={() => openAdd(id)}
                      onKeyDown={(e) => activate(e, () => openAdd(id))}
                      className={cx("group/a cursor-pointer outline-none transition-opacity", selected === id ? "opacity-100" : "opacity-0 group-hover:opacity-100 group-focus-within:opacity-100")}
                      data-export="skip"
                    >
                      <circle r={10} strokeWidth={1.5} className="fill-indigo-50 stroke-indigo-500 group-hover/a:fill-indigo-100" />
                      <circle r={13} className="fill-none stroke-indigo-500 opacity-0 group-focus-visible/a:opacity-100" strokeWidth={2} />
                      <path d="M -4.5 0 H 4.5 M 0 -4.5 V 4.5" className="stroke-indigo-800" strokeWidth={1.75} strokeLinecap="round" />
                    </g>
                  ) : null}
                </g>
              );
            })}
          </g>
        </svg>

        {panel ? (
          <aside
            aria-label={panel.kind === "details" ? "Business view details" : "CI details"}
            onKeyDown={(e) => {
              if (e.key === "Escape") setPanel(null);
            }}
            className="absolute inset-y-0 right-0 z-10 w-[min(22rem,100%)] overflow-y-auto border-l border-sd-border bg-white p-4 shadow-pop"
          >
            <div className="mb-3 flex items-start justify-between gap-2">
              <h2 ref={heading} tabIndex={-1} className="text-[1rem] font-semibold text-sd-title outline-none">
                {panel.kind === "details" ? "Business view details" : nameOf(panel.id)}
              </h2>
              <button type="button" onClick={() => setPanel(null)} aria-label="Close the panel" className="rounded-md p-1 text-slate-500 hover:bg-slate-100">
                <X className="h-4 w-4" aria-hidden />
              </button>
            </div>
            {panel.kind === "details" ? (
              details
            ) : (
              <CiPanelBody
                data={panel.data}
                expanded={open.has(panel.id)}
                isBase={panel.id === view.baseCiId}
                canAdd={canManage && Boolean(cis[panel.id]?.editable)}
                onToggle={(cis[panel.id]?.relationships ?? 0) > 0 ? () => void toggle(panel.id) : undefined}
                onAdd={() => openAdd(panel.id)}
              />
            )}
          </aside>
        ) : null}

        <div className="pointer-events-none absolute bottom-3 left-3 right-3 flex flex-col items-start gap-1.5">
          {graph.capped ? <p className="rounded-md bg-amber-50 px-2.5 py-1 text-xs text-amber-800">This view shows the first {MAX_VIEW_CIS} CIs. Hide some relationships to see others.</p> : null}
          <p role="status" aria-live="polite" className={cx("rounded-md px-2.5 py-1 text-xs empty:hidden", message?.error ? "bg-red-50 text-red-700" : "bg-sd-surface/95 text-sd-text shadow")}>
            {message?.text ?? ""}
          </p>
          {message ? <CloseMessage onClose={() => setMessage(null)} className="pointer-events-auto rounded-md bg-sd-surface/95 px-2.5 py-1 text-xs font-semibold text-sd-text underline shadow" /> : null}
        </div>
      </div>

      {/* Visible overflow: the CI picker's list may reach below the dialog. */}
      <dialog ref={dialog} aria-labelledby="bv-add-title" onClose={() => setAddFor(null)} className="m-auto w-[min(32rem,calc(100vw-2rem))] overflow-visible rounded-xl border border-sd-border bg-white p-0 text-sd-text shadow-pop backdrop:bg-black/30">
        {addFor && cis[addFor] ? <AddRelationshipForm key={addFor} viewId={view.id} source={cis[addFor]} types={relationshipTypes} onDone={added} onCancel={() => dialog.current?.close()} /> : null}
      </dialog>

      <details className="border-t border-sd-border px-4 py-3" data-item="relationship-list">
        <summary className="cursor-pointer text-[0.8125rem] font-semibold text-sd-title">
          Relationships shown ({rows.length}) · {graph.nodes.length} {graph.nodes.length === 1 ? "CI" : "CIs"}
        </summary>
        <div className="mt-3">
          <Table head={["From", "Relationship", "To"]} empty="Only the base CI is shown. It has no relationships you can see yet.">
            {rows.map((r) => (
              <tr key={r.id}>
                <Td>{r.from}</Td>
                <Td>{r.label}</Td>
                <Td>{r.to}</Td>
              </tr>
            ))}
          </Table>
        </div>
      </details>
    </div>
  );
}
