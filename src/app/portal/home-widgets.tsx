// The portal home's widgets under the hero: My summary, Announcements and My assets.
import { Box, Cpu, HardDrive, Laptop, Monitor, Printer, Router, Server, Smartphone, type LucideIcon } from "lucide-react";
import Link from "next/link";
import type { ReactNode } from "react";
import { typeIcon } from "@/lib/assets/tree";
import { SUMMARY_FILTERS, type SummaryFilter } from "@/lib/portal";
import { formatDateTime } from "@/lib/time";

/** A white card with a title row; the body scrolls inside a fixed height. */
export function HomeWidget({ id, title, href, children }: { id: string; title: string; href?: string; children: ReactNode }) {
  return (
    <section aria-labelledby={id} className="flex min-w-0 flex-col rounded-lg border border-sd-border bg-white">
      <h2 id={id} className="flex min-h-[4.2667rem] items-center px-[0.8rem] py-[1.0667rem] text-[1.0667rem] font-normal text-sd-title">
        {href ? (
          <Link href={href} className="hover:text-indigo-700 hover:underline">
            {title}
          </Link>
        ) : (
          title
        )}
      </h2>
      <div className="h-[18rem] overflow-y-auto">{children}</div>
    </section>
  );
}

function Band({ children }: { children: ReactNode }) {
  return <h3 className="bg-sd-panel px-[0.8rem] py-2 text-[0.8rem] font-semibold text-sd-label">{children}</h3>;
}

const cell = "flex flex-col items-center justify-center gap-0.5 border-b border-r border-sd-border py-3 last:border-r-0 hover:bg-slate-50";

function Count({ href, value, label, done = false }: { href: string; value: number; label: string; done?: boolean }) {
  return (
    <Link href={href} className={cell}>
      {/* The reference's green is too light on white; green-700 keeps the contrast. */}
      <span className={done ? "text-[1.2rem] tabular-nums text-green-700" : "text-[1.2rem] tabular-nums text-sd-text"}>{value}</span>
      <span className="text-[0.8667rem] text-sd-label">{label}</span>
    </Link>
  );
}

function SummaryCount({ k, counts }: { k: SummaryFilter; counts: Record<SummaryFilter, number> }) {
  const f = SUMMARY_FILTERS[k];
  return <Count href={`/portal/requests?tab=${f.tab}&filter=${k}`} value={counts[k]} label={f.label} done={k === "done"} />;
}

/**
 * The requester's own requests counted per summary filter, each linking to its list. People who
 * approve (or ever have) also see what waits on them, in place of the reference's Tasks.
 */
export function SummaryWidget({ counts, waiting }: { counts: Record<SummaryFilter, number>; waiting: number | null }) {
  return (
    <HomeWidget id="home-summary" title="My summary">
      <Band>Requests</Band>
      <div className="grid grid-cols-3">
        <SummaryCount k="pending" counts={counts} />
        <SummaryCount k="on_hold" counts={counts} />
        <SummaryCount k="done" counts={counts} />
      </div>
      <div className="grid grid-cols-2">
        <SummaryCount k="awaiting" counts={counts} />
        <SummaryCount k="confirm" counts={counts} />
      </div>
      {waiting !== null ? (
        <>
          <Band>Approvals</Band>
          <div className="grid grid-cols-1">
            <Count href="/approvals" value={waiting} label="Waiting for you" />
          </div>
        </>
      ) : null}
    </HomeWidget>
  );
}

export function AnnouncementsWidget({ items }: { items: { id: string; title: string; startsAt: Date }[] }) {
  return (
    <HomeWidget id="home-announcements" title="Announcements" href="/portal/announcements">
      {items.length ? (
        <ul>
          {items.map((a) => (
            <li key={a.id} className="border-b border-sd-border px-[0.8rem] py-2.5">
              <Link href={`/portal/announcements/${a.id}`} className="block text-[0.8667rem] text-sd-text hover:text-indigo-700 hover:underline">
                {a.title}
              </Link>
              <span className="block text-[0.8rem] text-sd-label">{formatDateTime(a.startsAt)}</span>
            </li>
          ))}
        </ul>
      ) : (
        <p className="px-[0.8rem] py-3 text-[0.8667rem] text-sd-muted">No announcements right now.</p>
      )}
    </HomeWidget>
  );
}

/** Lucide icons for the keys typeIcon guesses from a product type's name. */
const ASSET_ICON: Record<string, LucideIcon> = {
  laptop: Laptop,
  smartphone: Smartphone,
  printer: Printer,
  server: Server,
  router: Router,
  "hard-drive": HardDrive,
  cpu: Cpu,
  monitor: Monitor,
  box: Box,
};

export type HomeAsset = {
  id: string;
  name: string;
  tag: string;
  serialNumber: string | null;
  product: { name: string; productType: { name: string } };
};

/** The assets assigned to the requester, each with a "Report an issue" pill when there is an incident template. */
export function AssetsWidget({ assets, incidentId }: { assets: HomeAsset[]; incidentId: string | null }) {
  return (
    <HomeWidget id="home-assets" title="My assets" href="/portal/assets">
      {assets.length ? (
        <ul>
          {assets.map((a) => {
            const Icon = ASSET_ICON[typeIcon(a.product.productType.name)] ?? Box;
            return (
              <li key={a.id} className="flex items-center gap-3 border-b border-sd-border px-[0.8rem] py-3">
                <Icon className="h-[2.6667rem] w-[2.6667rem] shrink-0 text-slate-500" strokeWidth={1.25} aria-hidden />
                <div className="min-w-0">
                  <p className="truncate text-[0.8667rem] text-sd-text">{a.name}</p>
                  <p className="text-[0.8rem] text-sd-label">{a.product.name}</p>
                  {a.serialNumber ? <p className="text-[0.8rem] text-sd-label">Serial Number : {a.serialNumber}</p> : null}
                </div>
                {incidentId ? (
                  <Link
                    href={`/portal/new/${incidentId}?asset=${a.id}`}
                    aria-label={`Report an issue with ${a.name}`}
                    className="ml-auto inline-flex h-[1.6667rem] shrink-0 items-center whitespace-nowrap rounded-full border border-sd-input px-2.5 text-[0.8rem] text-sd-muted hover:bg-slate-50"
                  >
                    Report an issue
                  </Link>
                ) : null}
              </li>
            );
          })}
        </ul>
      ) : (
        <p className="px-[0.8rem] py-3 text-[0.8667rem] text-sd-muted">Nothing is assigned to you.</p>
      )}
    </HomeWidget>
  );
}
