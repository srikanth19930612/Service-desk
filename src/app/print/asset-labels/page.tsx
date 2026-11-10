import { redirect } from "next/navigation";
import { PrintButton } from "@/components/print-button";
import { groupWhere } from "@/lib/assets/groups";
import { assetWhereFor } from "@/lib/assets/scope";
import { requireUser } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { code128Widths } from "@/lib/labels/code128";
import { qrMatrix } from "@/lib/labels/qr";
import { appUrl } from "@/lib/mail/outbox";

const MAX_LABELS = 60;
const QUIET = 10;

function Barcode({ text }: { text: string }) {
  const widths = code128Widths(text);
  const total = widths.reduce((a, b) => a + b, 0) + QUIET * 2;
  // Left edge of each bar or space: the quiet zone plus everything before it.
  const starts = widths.reduce<number[]>((acc, w, i) => [...acc, i === 0 ? QUIET : acc[i - 1] + widths[i - 1]], []);
  const bars = widths.map((w, i) => (i % 2 === 0 ? <rect key={i} x={starts[i]} y={0} width={w} height={40} /> : null));
  return (
    <svg viewBox={`0 0 ${total} 40`} className="h-10 w-full" preserveAspectRatio="none" role="img" aria-label={`Barcode ${text}`} shapeRendering="crispEdges">
      <rect width={total} height={40} fill="#fff" />
      <g fill="#000">{bars}</g>
    </svg>
  );
}

function Qr({ text }: { text: string }) {
  const m = qrMatrix(text);
  const size = m.length + 8;
  return (
    <svg viewBox={`0 0 ${size} ${size}`} className="h-24 w-24 shrink-0" role="img" aria-label="QR code with the asset's link" shapeRendering="crispEdges">
      <rect width={size} height={size} fill="#fff" />
      <g fill="#000">{m.flatMap((row, r) => row.map((dark, c) => (dark ? <rect key={`${r}-${c}`} x={c + 4} y={r + 4} width={1} height={1} /> : null)))}</g>
    </svg>
  );
}

/** Printable asset labels: tag as a Code 128 barcode and the asset's link as a QR code. */
export default async function AssetLabelsPage({ searchParams }: PageProps<"/print/asset-labels">) {
  const user = await requireUser();
  if (user.userType !== "TECHNICIAN") redirect("/portal");
  const scope = assetWhereFor(user, "view");
  if (!scope) redirect("/forbidden");
  const sp = await searchParams;
  const ids = typeof sp.ids === "string" ? [...new Set(sp.ids.split(",").filter(Boolean))].slice(0, MAX_LABELS) : [];
  const group = typeof sp.group === "string" ? sp.group : "";
  const chosen = !ids.length && group ? await db.assetGroup.findUnique({ where: { id: group }, select: { id: true, kind: true, criteria: true } }) : null;
  const assets =
    ids.length || chosen
      ? await db.asset.findMany({
          where: { AND: [scope, ids.length ? { id: { in: ids } } : groupWhere(chosen!)] },
          orderBy: { tag: "asc" },
          take: MAX_LABELS,
          include: { product: { select: { name: true } } },
        })
      : [];
  const base = appUrl();
  return (
    <div className="mx-auto max-w-4xl bg-white p-6 text-slate-900">
      <div className="mb-4 flex items-center justify-between gap-2 print:hidden">
        <p className="text-sm text-slate-600">
          {assets.length} label{assets.length === 1 ? "" : "s"}
          {assets.length === MAX_LABELS ? ` (at most ${MAX_LABELS} at a time)` : ""}.
        </p>
        <PrintButton />
      </div>
      {assets.length === 0 ? <p className="text-sm text-slate-600">No assets to print. Select assets in the asset list, then choose Print labels.</p> : null}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 print:grid-cols-2">
        {assets.map((a) => (
          <div key={a.id} className="flex break-inside-avoid items-center gap-3 rounded border border-slate-300 p-3">
            <Qr text={`${base}/assets/${a.id}`} />
            <div className="min-w-0 flex-1">
              <div className="truncate text-sm font-semibold">{a.name}</div>
              <div className="truncate text-xs text-slate-600">{a.product.name}</div>
              <Barcode text={a.tag} />
              <div className="text-center font-mono text-sm tracking-wider">{a.tag}</div>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
