// The portal home's widgets under the hero: My summary, Announcements, Popular solutions, My assets,
// My pending surveys, Consumables given to me and Frequently used templates.
import { Box, Cpu, HardDrive, Laptop, Monitor, Printer, Router, Server, Smartphone, type LucideIcon } from "lucide-react";
import Link from "next/link";
import type { ReactNode } from "react";
import { FollowButton } from "@/components/announcement-discussion";
import { ModuleIcon } from "@/components/screens";
import { typeIcon } from "@/lib/assets/tree";
import { SUMMARY_FILTERS, type SummaryFilter } from "@/lib/portal";
import { PORTAL_WIDGETS } from "@/lib/portal-pages";
import { formatDate, formatDateTime } from "@/lib/time";

/** A white card with a title row; the body scrolls inside a fixed height, or grows to show everything (`grow`). */
export function HomeWidget({ id, title, href, grow = false, children }: { id: string; title: string; href?: string; grow?: boolean; children: ReactNode }) {
  return (
    <section aria-labelledby={id} className="flex min-w-0 flex-col overflow-hidden rounded-xl bg-white shadow-card">
      <h2 id={id} className="flex min-h-14 items-center px-5 pt-1 text-[1.0625rem] font-extrabold text-sd-title">
        {href ? (
          <Link href={href} className="hover:text-indigo-700 hover:underline">
            {title}
          </Link>
        ) : (
          title
        )}
      </h2>
      <div className={grow ? "min-h-[18rem]" : "h-[18rem] overflow-y-auto"}>{children}</div>
    </section>
  );
}

function Band({ children }: { children: ReactNode }) {
  return <h3 className="px-5 pb-1 pt-2 text-[0.6875rem] font-bold uppercase tracking-[0.09em] text-indigo-600">{children}</h3>;
}

const cell = "m-1 flex flex-col items-center justify-center gap-0.5 rounded-[0.875rem] bg-sd-bubble py-3 hover:bg-indigo-50";

function Count({ href, value, label, done = false }: { href: string; value: number; label: string; done?: boolean }) {
  return (
    <Link href={href} className={cell}>
      {/* The reference's green is too light on white; green-700 keeps the contrast. */}
      <span className={done ? "text-[1.375rem] font-semibold tracking-[-0.02em] tabular-nums text-green-700" : "text-[1.375rem] font-semibold tracking-[-0.02em] tabular-nums text-sd-title"}>{value}</span>
      <span className="text-[0.8125rem] text-sd-muted">{label}</span>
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
    <HomeWidget id="home-summary" title="My summary" grow>
      <Band>Requests</Band>
      <div className="grid grid-cols-3 px-2">
        <SummaryCount k="pending" counts={counts} />
        <SummaryCount k="on_hold" counts={counts} />
        <SummaryCount k="done" counts={counts} />
      </div>
      <div className="grid grid-cols-2 px-2">
        <SummaryCount k="awaiting" counts={counts} />
        <SummaryCount k="confirm" counts={counts} />
      </div>
      {waiting !== null ? (
        <>
          <Band>Approvals</Band>
          <div className="grid grid-cols-1 px-2 pb-2">
            <Count href="/approvals" value={waiting} label="Waiting for you" />
          </div>
        </>
      ) : null}
    </HomeWidget>
  );
}

/** The running announcements, each with its date and (Phase 351) the reference's Follow / Following button. */
export function AnnouncementsWidget({ items }: { items: { id: string; title: string; startsAt: Date; following: boolean }[] }) {
  return (
    <HomeWidget id="home-announcements" title="Announcements" href="/portal/announcements">
      {items.length ? (
        <ul>
          {items.map((a) => (
            <li key={a.id} className="flex items-start gap-3 border-b border-sd-border px-4 py-2.5 last:border-b-0">
              <div className="min-w-0 flex-1">
                <Link href={`/portal/announcements/${a.id}`} className="block text-[0.875rem] font-medium text-sd-title hover:text-indigo-700 hover:underline">
                  {a.title}
                </Link>
                <span className="block text-[0.75rem] text-sd-muted">{formatDateTime(a.startsAt)}</span>
              </div>
              <div className="shrink-0">
                <FollowButton id={a.id} where="portal" following={a.following} title={a.title} />
              </div>
            </li>
          ))}
        </ul>
      ) : (
        <p className="px-4 py-3 text-[0.8125rem] text-sd-muted">No announcements right now.</p>
      )}
    </HomeWidget>
  );
}

/** Phase 339: the most read articles the requester may open (the reference's Popular Solutions widget). */
export function PopularSolutionsWidget({ items }: { items: { number: number; title: string; reference: string; views: number }[] }) {
  return (
    <HomeWidget id="home-solutions" title="Popular solutions" href="/portal/solutions">
      {items.length ? (
        <ul>
          {items.map((s) => (
            <li key={s.number} className="border-b border-sd-border px-4 py-2.5 last:border-b-0">
              <Link href={`/portal/solutions/${s.number}`} className="block text-[0.875rem] font-medium text-sd-title hover:text-indigo-700 hover:underline">
                {s.title}
              </Link>
              <span className="block text-[0.75rem] text-sd-muted">
                {s.reference} · {s.views} view{s.views === 1 ? "" : "s"}
              </span>
            </li>
          ))}
        </ul>
      ) : (
        <p className="px-4 py-3 text-[0.8125rem] text-sd-muted">No articles yet.</p>
      )}
    </HomeWidget>
  );
}

/**
 * Phase 352, the reference's "My pending surveys": the satisfaction surveys sent to the requester
 * that can still be answered, newest first. Each opens the survey signed in (the emailed link's
 * token is not kept, so the row leads to the portal's own survey page).
 */
export function PendingSurveysWidget({ items }: { items: { id: string; reference: string; subject: string; sentAt: Date }[] }) {
  return (
    <HomeWidget id="home-surveys" title="My pending surveys">
      {items.length ? (
        <ul>
          {items.map((s) => (
            <li key={s.id} className="flex items-center gap-3 border-b border-sd-border px-4 py-2.5 last:border-b-0">
              <div className="min-w-0 flex-1">
                <p className="truncate text-[0.875rem] font-medium text-sd-title">{s.subject}</p>
                <p className="text-[0.75rem] text-sd-muted">
                  {s.reference} · Sent {formatDateTime(s.sentAt)}
                </p>
              </div>
              <Link
                href={`/portal/surveys/${s.id}`}
                aria-label={`Take the survey for ${s.reference} ${s.subject}`}
                className="inline-flex h-[1.6667rem] shrink-0 items-center whitespace-nowrap rounded-full border border-sd-input px-2.5 text-[0.8rem] text-sd-muted hover:bg-slate-50"
              >
                Take survey
              </Link>
            </li>
          ))}
        </ul>
      ) : (
        <p className="px-4 py-3 text-[0.8125rem] text-sd-muted">No surveys are waiting for you.</p>
      )}
    </HomeWidget>
  );
}

export type HomeConsumable = { id: string; name: string; unit: string; quantity: number; issuedAt: Date; request: { number: number; reference: string } | null };

/**
 * Phase 353, the reference's consumables widget: what the Assets tab's "Consumables given to me"
 * view lists, newest first, each at the amount it gives now, with the day it was given and the
 * person's own request it was given for. The title opens that view; when the view holds more than
 * the widget lists, a last row says how many.
 */
export function ConsumablesWidget({ items, total }: { items: HomeConsumable[]; total: number }) {
  const all = "/portal/assets?view=consumables";
  return (
    <HomeWidget id="home-consumables" title={PORTAL_WIDGETS.consumables} href={all}>
      {items.length ? (
        <ul>
          {items.map((c) => (
            <li key={c.id} className="flex items-center gap-3 border-b border-sd-border px-4 py-2.5 last:border-b-0">
              <div className="min-w-0 flex-1">
                <p className="truncate text-[0.875rem] font-medium text-sd-title">{c.name}</p>
                <p className="text-[0.75rem] text-sd-muted">
                  Given on {formatDate(c.issuedAt)}
                  {c.request ? (
                    <>
                      {" · For "}
                      <Link href={`/portal/requests/${c.request.number}`} className="text-sd-ref hover:underline">
                        {c.request.reference}
                      </Link>
                    </>
                  ) : null}
                </p>
              </div>
              <span className="shrink-0 whitespace-nowrap text-[0.8125rem] tabular-nums text-sd-text">
                {c.quantity} {c.unit}
              </span>
            </li>
          ))}
          {total > items.length ? (
            <li className="px-4 py-2.5 text-[0.8125rem]">
              <Link href={all} className="font-medium text-indigo-700 hover:underline">
                View all {total}
              </Link>
            </li>
          ) : null}
        </ul>
      ) : (
        <p className="px-4 py-3 text-[0.8125rem] text-sd-muted">No consumables were given to you.</p>
      )}
    </HomeWidget>
  );
}

export type HomeTemplate = { id: string; name: string; kind: "INCIDENT" | "SERVICE_REQUEST"; count: number; lastUsedAt: Date };

/**
 * Phase 354, the reference's frequently used templates: the request templates the person raises
 * most, most used first, each opening its request form at the Catalog's own address. Only templates
 * the Catalog offers them now are listed. The title opens the Catalog.
 */
export function FrequentTemplatesWidget({ items }: { items: HomeTemplate[] }) {
  return (
    <HomeWidget id="home-frequent" title={PORTAL_WIDGETS.frequent} href="/portal/catalog">
      {items.length ? (
        <ul>
          {items.map((t) => (
            <li key={t.id} className="flex items-center gap-3 border-b border-sd-border px-4 py-2.5 last:border-b-0">
              <ModuleIcon module={t.kind === "INCIDENT" ? "incident" : "service"} />
              <div className="min-w-0 flex-1">
                <Link href={`/portal/new/${t.id}`} className="block truncate text-[0.875rem] font-medium text-sd-title hover:text-indigo-700 hover:underline">
                  {t.name}
                </Link>
                <span className="block text-[0.75rem] text-sd-muted">
                  Used {t.count} time{t.count === 1 ? "" : "s"} · Last on {formatDate(t.lastUsedAt)}
                </span>
              </div>
            </li>
          ))}
        </ul>
      ) : (
        <p className="px-4 py-3 text-[0.8125rem] text-sd-muted">The templates you use most will be listed here.</p>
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
export function AssetsWidget({ assets, incidentId, auditWaiting = 0 }: { assets: HomeAsset[]; incidentId: string | null; auditWaiting?: number }) {
  return (
    <HomeWidget id="home-assets" title="My assets" href="/portal/assets">
      {/* Phase 363: an open asset audit is asking the person about their assets; the answers are given on the Assets tab. */}
      {auditWaiting ? (
        <p data-audit-waiting className="border-b border-sd-border px-4 py-2 text-[0.8125rem] text-sd-text">
          <Link href="/portal/assets" className="text-sd-ref hover:underline">
            {auditWaiting === 1 ? "1 asset is" : `${auditWaiting} assets are`} waiting for your answer in an asset audit.
          </Link>
        </p>
      ) : null}
      {assets.length ? (
        <ul>
          {assets.map((a) => {
            const Icon = ASSET_ICON[typeIcon(a.product.productType.name)] ?? Box;
            return (
              <li key={a.id} className="flex items-center gap-3 border-b border-sd-border px-4 py-3 last:border-b-0">
                <span aria-hidden className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-slate-100 text-slate-500"><Icon className="h-[1.125rem] w-[1.125rem]" strokeWidth={1.75} /></span>
                <div className="min-w-0">
                  <p className="truncate text-[0.875rem] font-medium text-sd-title">{a.name}</p>
                  <p className="text-[0.75rem] text-sd-muted">{a.product.name}</p>
                  {a.serialNumber ? <p className="text-[0.75rem] text-sd-muted">Serial Number : {a.serialNumber}</p> : null}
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
        <p className="px-4 py-3 text-[0.8125rem] text-sd-muted">Nothing is assigned to you.</p>
      )}
    </HomeWidget>
  );
}
