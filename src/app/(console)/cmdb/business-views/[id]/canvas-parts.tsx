"use client";

import Link from "next/link";
import { useActionState } from "react";
import { CiPicker } from "@/components/ci-picker";
import { Badge, Button } from "@/components/ui";
import type { ViewCi } from "@/lib/cmdb/business-views";
import type { FormState } from "@/lib/form";
import { addRelationshipsAction, type CiPanel } from "../actions";

export type RelationshipChoice = { id: string; name: string; inverseName: string };
type Added = (NonNullable<FormState> & { changed?: string[] }) | undefined;

/**
 * Add Relationship from a CI on the canvas: one relationship from it to each picked CI.
 * Each type is offered in both directions, read from this CI ("hosts", "runs on").
 */
export function AddRelationshipForm({
  viewId,
  source,
  types,
  onDone,
  onCancel,
}: {
  viewId: string;
  source: ViewCi;
  types: RelationshipChoice[];
  onDone: (result: NonNullable<Added>) => Promise<void> | void;
  onCancel: () => void;
}) {
  const [state, action, pending] = useActionState(async (prev: Added, formData: FormData): Promise<Added> => {
    const result = await addRelationshipsAction(viewId, source.id, prev, formData);
    if (result?.ok) await onDone(result);
    return result;
  }, undefined);
  const choices = types
    .flatMap((t) => [{ value: `out:${t.id}`, label: t.name }, ...(t.inverseName && t.inverseName !== t.name ? [{ value: `in:${t.id}`, label: t.inverseName }] : [])])
    .sort((a, b) => a.label.localeCompare(b.label));
  const err = (name: string) =>
    state?.fieldErrors?.[name]?.map((e) => (
      <p key={e} className="mt-1 text-xs text-red-600">
        {e}
      </p>
    ));
  return (
    <form action={action} className="space-y-4 p-5" noValidate>
      <div>
        <h2 id="bv-add-title" className="text-[1.0625rem] font-semibold text-sd-title">
          Add a relationship
        </h2>
        <p className="mt-1 text-[0.8125rem] text-sd-muted">
          From <strong className="text-sd-text">{source.name}</strong> ({source.type}) to the CIs you pick.
        </p>
      </div>
      <div>
        <label htmlFor="bv-relationship" className="block text-[0.8125rem] font-semibold text-sd-text">
          Relationship
        </label>
        <select
          id="bv-relationship"
          name="relationship"
          autoFocus
          defaultValue=""
          aria-invalid={state?.fieldErrors?.relationship ? true : undefined}
          className="mt-1 block h-[2rem] w-full rounded border border-sd-input bg-white px-2 text-[0.8667rem] text-sd-text focus:border-indigo-500 focus:outline-none focus:ring-1 focus:ring-indigo-200"
        >
          <option value="">— Choose —</option>
          {choices.map((c) => (
            <option key={c.value} value={c.value}>
              {source.name} {c.label} …
            </option>
          ))}
        </select>
        {err("relationship")}
      </div>
      <div>
        <span id="bv-others-label" className="block text-[0.8125rem] font-semibold text-sd-text">
          Related CIs
        </span>
        <CiPicker name="otherIds" label="Related CIs" multiple linkable exclude={[source.id]} invalid={Boolean(state?.fieldErrors?.otherIds)} />
        {err("otherIds")}
      </div>
      {state?.error ? (
        <p role="alert" className="rounded-md bg-red-50 px-3 py-2 text-sm text-red-700">
          {state.error}
        </p>
      ) : null}
      <div className="flex justify-end gap-2">
        <Button type="button" variant="secondary" onClick={onCancel}>
          Cancel
        </Button>
        <Button type="submit" disabled={pending}>
          {pending ? "Adding…" : "Add"}
        </Button>
      </div>
    </form>
  );
}

/** A CI's details in the canvas side panel. */
export function CiPanelBody({
  data,
  expanded,
  isBase,
  canAdd,
  onToggle,
  onAdd,
}: {
  data: CiPanel | { error: string } | undefined;
  expanded: boolean;
  isBase: boolean;
  canAdd: boolean;
  onToggle?: () => void;
  onAdd?: () => void;
}) {
  if (!data) return <p className="text-sm text-sd-muted">Loading…</p>;
  if ("error" in data) return <p className="text-sm text-red-600">{data.error}</p>;
  const rows: [string, React.ReactNode][] = [
    ["CI type", data.type],
    ["State", <Badge key="s" color={data.stateColor ?? "#64748b"}>{data.state}</Badge>],
    ["Owner", data.owner ?? "—"],
    ["Managed by", data.managedBy ?? "—"],
    ["Site", data.site ?? "—"],
    [
      "Asset",
      data.asset ? (
        <Link key="a" href={`/assets/${data.asset.id}`} className="text-indigo-700 hover:underline">
          {data.asset.tag}
        </Link>
      ) : (
        "—"
      ),
    ],
  ];
  return (
    <div className="space-y-4 text-[0.8125rem]">
      {isBase ? <p className="inline-block rounded-full bg-indigo-50 px-2 py-0.5 text-xs font-medium text-indigo-800">Base CI</p> : null}
      {data.downNow ? <p className="rounded-md bg-red-50 px-2.5 py-1.5 text-red-700">Down now: a downtime is under way.</p> : null}
      <dl className="grid grid-cols-[7rem_1fr] gap-x-3 gap-y-1.5">
        {rows.map(([label, value]) => (
          <div key={label} className="contents">
            <dt className="text-sd-muted">{label}</dt>
            <dd className="text-sd-text">{value}</dd>
          </div>
        ))}
      </dl>
      {data.description ? <p className="line-clamp-4 whitespace-pre-wrap text-sd-text">{data.description}</p> : null}
      <div>
        <h3 className="mb-1 text-xs font-semibold uppercase tracking-[0.06em] text-sd-muted">Open records</h3>
        <ul className="space-y-0.5 text-sd-text">
          <li>Problems: {data.problems}</li>
          <li>Changes: {data.changes}</li>
          <li>Releases: {data.releases}</li>
        </ul>
      </div>
      <div className="flex flex-wrap gap-2">
        <Link href={`/cmdb/${data.id}`} className="inline-flex h-8 items-center rounded-[0.625rem] bg-indigo-600 px-3 text-[0.8125rem] font-semibold text-white hover:bg-indigo-700">
          Open the CI
        </Link>
        {!isBase && onToggle ? (
          <Button type="button" variant="secondary" onClick={onToggle}>
            {expanded ? "Hide relationships" : "Show relationships"}
          </Button>
        ) : null}
        {canAdd && onAdd ? (
          <Button type="button" variant="secondary" onClick={onAdd}>
            Add a relationship
          </Button>
        ) : null}
      </div>
    </div>
  );
}

const STYLE_PROPS = ["fill", "fill-opacity", "stroke", "stroke-width", "stroke-dasharray", "stroke-linejoin", "paint-order", "opacity", "font-family", "font-size", "font-weight", "text-anchor", "dominant-baseline"];

/** The file name for an export: the view's name in lower case with dashes. */
export function exportName(name: string, ext: string) {
  const slug = name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "business-view";
  return `${slug}.${ext}`;
}

/**
 * Draws the diagram group as a PNG and downloads it. Colours come from the page's computed
 * styles, copied onto a clone, since a picture made from SVG cannot see the page's CSS.
 */
export async function downloadPng(diagram: SVGGElement, box: { x: number; y: number; width: number; height: number }, background: string, fileName: string) {
  const ns = "http://www.w3.org/2000/svg";
  const clone = diagram.cloneNode(true) as SVGGElement;
  const from = [diagram, ...diagram.querySelectorAll("*")];
  const to = [clone, ...clone.querySelectorAll("*")];
  from.forEach((el, i) => {
    const cs = getComputedStyle(el);
    (to[i] as SVGElement).setAttribute("style", STYLE_PROPS.map((p) => `${p}:${cs.getPropertyValue(p)}`).join(";"));
    to[i].removeAttribute("class");
  });
  clone.removeAttribute("transform");
  clone.querySelectorAll("[data-export='skip']").forEach((n) => n.remove());
  const svg = document.createElementNS(ns, "svg");
  svg.setAttribute("xmlns", ns);
  svg.setAttribute("viewBox", `${box.x} ${box.y} ${box.width} ${box.height}`);
  svg.setAttribute("width", String(box.width));
  svg.setAttribute("height", String(box.height));
  const bg = document.createElementNS(ns, "rect");
  for (const [k, v] of Object.entries({ x: box.x, y: box.y, width: box.width, height: box.height })) bg.setAttribute(k, String(v));
  bg.setAttribute("style", `fill:${background}`);
  svg.append(bg, clone);
  const img = new Image();
  img.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(new XMLSerializer().serializeToString(svg))}`;
  await img.decode();
  const scale = Math.min(2, 8000 / Math.max(box.width, box.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.ceil(box.width * scale);
  canvas.height = Math.ceil(box.height * scale);
  const ctx = canvas.getContext("2d");
  if (!ctx) return;
  ctx.scale(scale, scale);
  ctx.drawImage(img, 0, 0, box.width, box.height);
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/png"));
  if (!blob) return;
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = fileName;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}
