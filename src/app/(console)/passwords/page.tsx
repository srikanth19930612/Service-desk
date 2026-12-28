import Link from "next/link";
import { AppWindow, ChevronRight, FileSpreadsheet, Plus, Search, Server } from "lucide-react";
import { Button, ButtonLink, cx, Input, PageHeader } from "@/components/ui";
import type { Prisma } from "@/generated/prisma/client";
import { db } from "@/lib/db";
import { scopeFor } from "@/lib/permissions";
import { formatDate, formatTime } from "@/lib/time";
import { vaultReady } from "@/lib/vault/box";
import { isCredentialKind, KIND_GROUPS, whatOf } from "@/lib/vault/kinds";
import { keySavedState } from "@/lib/vault/key-saved";
import { changeDue, unlockedUntil } from "@/lib/vault/service";
import { requireVault } from "@/lib/vault/session";
import { GenerateButton } from "./generate-button";
import { LoginTable, type LoginRow } from "./login-table";
import { KeyNotice } from "./key-notice";
import { mayAddSite } from "./new-site/right";
import { UnlockBar } from "./vault-ui";
import { VaultOff } from "./vault-off";

const one = (v: string | string[] | undefined) => (typeof v === "string" ? v.trim().slice(0, 100) : "");
const FOUND_LIMIT = 200;

const ROW_SELECT = {
  id: true, systemName: true, kind: true, hostname: true, address: true, port: true, username: true, rotateEveryDays: true, passwordChangedAt: true, currentVersion: true, customerId: true, siteId: true,
  customer: { select: { name: true } },
  site: { select: { name: true } },
  secrets: { orderBy: { version: "desc" }, select: { version: true, createdAt: true, createdBy: { select: { name: true } } } },
} satisfies Prisma.CredentialSelect;
type Row = Prisma.CredentialGetPayload<{ select: typeof ROW_SELECT }>;

/** A place in the list: a site, or the logins of a customer (or of nobody) that name no site. */
type Place = { key: string; name: string; count: number };
type Group = { name: string; places: Place[] };

/** The logins at a place named in the address: a site's id, "customer-<id>" for one with no site, or "none". */
const atPlace = (key: string): Prisma.CredentialWhereInput => (key === "none" ? { siteId: null, customerId: null } : key.startsWith("customer-") ? { siteId: null, customerId: key.slice(9) } : { siteId: key });

/**
 * Phase 422: the logins kept for customers' systems; a password only on Show or Copy.
 * Phase 512: opens on the sites. Choose one, and its servers, switches, storage and applications open
 * one under the other, each login with its last five passwords on the same line. Each thing is added where
 * it belongs: a site over the sites, hardware and applications at their site. Who has access and what was
 * done is not here but in Setup > Password manager and the audit log.
 */
export default async function PasswordsPage({ searchParams }: PageProps<"/passwords">) {
  const { user, actor, scope, canReveal, canEdit, mayReveal, mayEdit, siteIds } = await requireVault("view");
  const sp = await searchParams;
  const q = one(sp.q);
  const chosen = one(sp.site);
  const archived = one(sp.archived) === "1";
  // Whoever adds passwords sees every site, so that the next one has a place; whoever only uses them, the sites that have some.
  const which = one(sp.sites);
  const everySite = which === "all" || (canEdit && which !== "kept");
  // The one that was added a moment ago: said, and its type is the one that stands open.
  const added = one(sp.added);
  const ready = vaultReady();
  const header = (
    <PageHeader
      title="Passwords"
      description="Your customers' servers, switches, storage and applications, site by site."
      actions={
        ready && canEdit ? (
          <>
            <GenerateButton />
            <ButtonLink href="/passwords/import" variant="secondary">
              <FileSpreadsheet aria-hidden className="h-4 w-4" />
              Upload Excel
            </ButtonLink>
          </>
        ) : null
      }
    />
  );
  if (!ready) {
    return (
      <div>
        {header}
        <VaultOff />
      </div>
    );
  }

  const listed: Prisma.CredentialWhereInput = { AND: [scope, { isArchived: archived }] };
  const [until, me, keySaved, counted, sites, customers, archivedCount] = await Promise.all([
    unlockedUntil(actor),
    db.user.findUnique({ where: { id: actor.id }, select: { totpEnabledAt: true } }),
    // The safety copy is made by an administrator, on the server.
    scopeFor(user.grants, "admin.users", "manage") === "ALL" ? keySavedState() : null,
    // Counted by the database, by place and kind.
    db.credential.groupBy({ by: ["customerId", "siteId", "kind"], where: listed, _count: { _all: true } }),
    // Someone limited to some sites sees those sites, not the whole list.
    db.site.findMany({ where: siteIds ? { id: { in: [...siteIds] } } : { OR: [{ isActive: true }, { credentials: { some: {} } }] }, orderBy: { name: "asc" }, select: { id: true, name: true, customerId: true, customer: { select: { name: true } } } }),
    siteIds ? [] : db.customer.findMany({ where: { credentials: { some: { siteId: null } } }, select: { id: true, name: true } }),
    db.credential.count({ where: { AND: [scope, { isArchived: true }] } }),
  ]);

  // The places on the left, under their customers.
  const countAt = (match: (c: (typeof counted)[number]) => boolean) => counted.filter(match).reduce((n, c) => n + c._count._all, 0);
  const groups = new Map<string, Group>();
  const put = (customer: string, place: Place) => {
    const g = groups.get(customer) ?? { name: customer, places: [] };
    g.places.push(place);
    groups.set(customer, g);
  };
  const withSome = sites.filter((s) => counted.some((c) => c.siteId === s.id));
  const listAll = !archived && (everySite || !counted.length);
  for (const s of listAll ? sites : sites.filter((s) => withSome.includes(s) || s.id === chosen)) put(s.customer?.name ?? "Sites with no customer", { key: s.id, name: s.name, count: countAt((c) => c.siteId === s.id) });
  for (const c of customers) {
    const n = countAt((x) => x.siteId === null && x.customerId === c.id);
    if (n) put(c.name, { key: `customer-${c.id}`, name: "No site", count: n });
  }
  const loose = countAt((c) => c.siteId === null && c.customerId === null);
  if (loose) put("No customer", { key: "none", name: "No site", count: loose });
  const tree = [...groups.values()].sort((a, b) => a.name.localeCompare(b.name));
  const places = tree.flatMap((g) => g.places.map((p) => ({ ...p, customer: g.name })));
  const total = counted.reduce((n, c) => n + c._count._all, 0);
  const current = q ? null : (places.find((p) => p.key === chosen) ?? (chosen ? null : (places.find((p) => p.count) ?? null)));

  const contains = { contains: q, mode: "insensitive" as const };
  const rows: Row[] = q
    ? await db.credential.findMany({
        where: { AND: [listed, { OR: [{ systemName: contains }, { hostname: contains }, { address: contains }, { username: contains }, { customer: { name: contains } }, { site: { name: contains } }] }] },
        orderBy: [{ customer: { name: "asc" } }, { site: { name: "asc" } }, { systemName: "asc" }, { hostname: "asc" }],
        take: FOUND_LIMIT + 1,
        select: ROW_SELECT,
      })
    : current
      ? await db.credential.findMany({ where: { AND: [listed, atPlace(current.key)] }, orderBy: [{ systemName: "asc" }, { hostname: "asc" }, { username: "asc" }], select: ROW_SELECT })
      : [];

  const rowOf = (c: Row): LoginRow => ({
    id: c.id,
    name: c.systemName,
    hostname: c.hostname,
    address: c.address ? `${c.address}${c.port ? `:${c.port}` : ""}` : null,
    username: c.username,
    changed: c.passwordChangedAt ? formatDate(c.passwordChangedAt) : null,
    due: changeDue(c),
    // Each was in use until the next one was set.
    previous: c.secrets.flatMap((s, i) => (s.version === c.currentVersion ? [] : [{ version: s.version, from: formatDate(s.createdAt), until: formatDate(c.secrets[i - 1]?.createdAt ?? c.passwordChangedAt), by: s.createdBy?.name ?? null }])),
    mayReveal: canReveal && mayReveal(c.siteId),
    mayEdit: canEdit && mayEdit(c.siteId) && !archived,
  });
  const param = (key: string) => `/passwords?site=${encodeURIComponent(key)}${archived ? "&archived=1" : ""}${which === "all" || which === "kept" ? `&sites=${which}` : ""}`;
  const kindOf = (kind: string) => (isCredentialKind(kind) ? kind : "other");
  const byKind = KIND_GROUPS.map((g) => ({ ...g, rows: rows.filter((r) => kindOf(r.kind) === g.kind) })).filter((g) => g.rows.length);
  // On a phone or a tablet the list and the site take turns: the list first, the site once it is chosen.
  const siteShown = Boolean(q || chosen);
  const fresh = added ? rows.find((r) => r.id === added) : undefined;
  const addHere = current && !archived && !current.key.includes("-") && current.key !== "none" && canEdit && mayEdit(current.key) ? current.key : null;
  const addSite = !archived && mayEdit(null) && mayAddSite(user, siteIds);

  return (
    <div>
      {header}
      {keySaved && !keySaved.saved ? <KeyNotice first={total === 0} /> : null}
      <UnlockBar until={until?.toISOString() ?? null} time={formatTime(until)} appReady={!!me?.totpEnabledAt} />
      <div className="grid grid-cols-[minmax(0,1fr)] items-start gap-4 min-[1240px]:grid-cols-[13rem_minmax(0,1fr)] min-[1360px]:grid-cols-[15.5rem_minmax(0,1fr)]">
        <div className={cx("rounded-lg bg-white p-3 shadow-card", siteShown && "hidden min-[1240px]:block")}>
          <form method="get" role="search" aria-label="Find a password" className="relative">
            <Search aria-hidden className="pointer-events-none absolute inset-y-0 left-2.5 my-auto h-4 w-4 text-sd-muted" />
            <Input name="q" defaultValue={q} placeholder="Site, server or IP address" aria-label="Find" className="!mt-0 pl-8" />
            {archived ? <input type="hidden" name="archived" value="1" /> : null}
          </form>
          {addSite ? (
            <ButtonLink href="/passwords/new-site" variant="secondary" className="mt-2 w-full">
              <Plus aria-hidden className="h-4 w-4" />
              New site
            </ButtonLink>
          ) : null}
          <nav aria-label="Sites" className="mt-3 min-[1240px]:max-h-[calc(100dvh-23rem)] min-[1240px]:overflow-y-auto">
            {tree.map((g) => (
              <section key={g.name} className="mb-3">
                <h2 className="px-2 pb-0.5 text-xs font-semibold text-sd-muted">{g.name}</h2>
                <ul>
                  {g.places.map((p) => {
                    const on = p.key === current?.key;
                    return (
                      <li key={p.key}>
                        <Link
                          href={param(p.key)}
                          aria-current={on ? "page" : undefined}
                          className={cx("flex min-h-10 items-center justify-between gap-2 rounded px-2 py-1.5 text-[0.875rem] min-[1240px]:min-h-8", on ? "bg-indigo-50 font-semibold text-indigo-700" : "text-sd-text hover:bg-slate-100")}
                        >
                          <span className="min-w-0 break-words">{p.name}</span>
                          <span className={cx("shrink-0 tabular-nums text-xs", on ? "text-indigo-700" : "text-sd-muted")}>{p.count || "none"}</span>
                        </Link>
                      </li>
                    );
                  })}
                </ul>
              </section>
            ))}
            {tree.length === 0 ? <p className="px-2 py-3 text-[0.8125rem] text-sd-muted">{archived ? "Nothing is archived." : "There is no site yet."}</p> : null}
          </nav>
          <div className="space-y-1 border-t border-sd-border px-2 pt-3 text-xs text-sd-muted" data-coverage>
            {archived ? (
              <Link href="/passwords" className="text-indigo-700 hover:underline">
                Back to the passwords in use
              </Link>
            ) : (
              <>
                <p>
                  {withSome.length} of {sites.length} {sites.length === 1 ? "site has" : "sites have"} passwords here.{" "}
                  {everySite && withSome.length && withSome.length < sites.length ? (
                    <Link href={canEdit ? "/passwords?sites=kept" : "/passwords"} className="text-indigo-700 hover:underline">
                      Show only these
                    </Link>
                  ) : !listAll && withSome.length < sites.length ? (
                    <Link href="/passwords?sites=all" className="text-indigo-700 hover:underline">
                      Show all sites
                    </Link>
                  ) : null}
                </p>
                {archivedCount ? (
                  <p>
                    <Link href="/passwords?archived=1" className="text-indigo-700 hover:underline">
                      Archived ({archivedCount})
                    </Link>
                  </p>
                ) : null}
              </>
            )}
          </div>
        </div>

        <div className={cx("min-w-0", !siteShown && "hidden min-[1240px]:block")}>
          {siteShown ? (
            <Link href={archived ? "/passwords?archived=1" : "/passwords"} className="mb-2 inline-flex min-h-10 items-center text-[0.875rem] text-indigo-700 hover:underline min-[1240px]:hidden">
              All sites
            </Link>
          ) : null}
          {q ? (
            <Found q={q} rows={rows} rowOf={rowOf} unlocked={!!until} empty={archived ? [] : sites.filter((s) => s.name.toLowerCase().includes(q.toLowerCase()) && !withSome.includes(s)).slice(0, 20)} />
          ) : current ? (
            <>
              <div className="mb-3 flex flex-wrap items-end justify-between gap-2" data-site={current.key}>
                <div>
                  <h2 className="text-lg font-semibold text-sd-title">{current.name}</h2>
                  <p className="text-[0.8125rem] text-sd-muted">
                    {current.customer}, {rows.length} {archived ? "archived " : ""}
                    {rows.length === 1 ? "password" : "passwords"}
                  </p>
                </div>
                {addHere ? <AddButtons site={addHere} /> : null}
              </div>
              {fresh ? (
                <p role="status" className="mb-2.5 rounded-md border border-green-200 bg-green-50 px-3 py-2 text-[0.8125rem] text-green-800">
                  <strong className="font-semibold">{fresh.systemName}</strong> is added. Its password is stored safely.
                </p>
              ) : null}
              {byKind.map((g, i) => (
                <details key={`${current.key}-${g.kind}-${fresh?.id ?? ""}`} open={fresh ? g.kind === kindOf(fresh.kind) : i === 0} className="group mb-2.5 rounded-lg bg-white shadow-card" data-kind={g.kind}>
                  <summary className="flex min-h-12 cursor-pointer select-none list-none items-center gap-2.5 rounded-lg px-4 py-2.5 hover:bg-slate-50 group-open:rounded-b-none [&::-webkit-details-marker]:hidden">
                    <ChevronRight aria-hidden className="h-4 w-4 shrink-0 text-sd-muted transition-transform group-open:rotate-90" />
                    <span className="text-[0.9375rem] font-semibold text-sd-title">{g.label}</span>
                    <span className="rounded-full bg-slate-100 px-2.5 py-0.5 text-xs font-semibold tabular-nums text-sd-muted">{g.rows.length}</span>
                  </summary>
                  <LoginTable rows={g.rows.map(rowOf)} unlocked={!!until} />
                  {addHere ? (
                    <p className="border-t border-sd-border px-4 py-2.5">
                      <Link href={`/passwords/new?for=${whatOf(g.kind)}&site=${addHere}&kind=${g.kind}`} className="inline-flex items-center gap-1 text-[0.8125rem] font-semibold text-indigo-700 hover:underline">
                        <Plus aria-hidden className="h-4 w-4" />
                        Add to {g.label.toLowerCase().replace("wi-fi", "Wi-Fi").replace("ups", "UPS").replace("(vms)", "(VMS)")}
                      </Link>
                    </p>
                  ) : null}
                </details>
              ))}
              {rows.length === 0 ? (
                <div className="rounded-lg bg-white p-5 text-[0.875rem] text-sd-text shadow-card">
                  <p className="text-base font-semibold text-sd-title">Nothing is kept for this site yet</p>
                  {addHere ? <p className="mt-1 max-w-prose text-sd-muted">Add hardware for a server, a switch, storage or a firewall. Add application for software with a sign-in of its own. Or upload many at once with Upload Excel.</p> : null}
                </div>
              ) : null}
            </>
          ) : (
            <div className="rounded-lg bg-white p-6 text-[0.875rem] text-sd-text shadow-card" data-empty>
              {chosen ? (
                <p>This site has no password you may see.</p>
              ) : (
                <>
                  <p className="text-base font-semibold text-sd-title">{archived ? "Nothing is archived" : "No passwords are kept yet"}</p>
                  {archived ? null : <p className="mt-1 max-w-prose text-sd-muted">{canEdit ? "Choose a site on the left and add its hardware and applications. Or bring in many at once with Upload Excel." : "The people who manage passwords have not added any for your sites."}</p>}
                </>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

/** The two things that are added at a site. */
function AddButtons({ site }: { site: string }) {
  return (
    <div className="flex flex-wrap gap-2">
      <ButtonLink href={`/passwords/new?for=hardware&site=${site}`}>
        <Server aria-hidden className="h-4 w-4" />
        Add hardware
      </ButtonLink>
      <ButtonLink href={`/passwords/new?for=application&site=${site}`}>
        <AppWindow aria-hidden className="h-4 w-4" />
        Add application
      </ButtonLink>
    </div>
  );
}

/** What a search found, each place under its own line. `empty`: sites of that name with nothing kept yet. */
function Found({ q, rows, rowOf, unlocked, empty }: { q: string; rows: Row[]; rowOf: (r: Row) => LoginRow; unlocked: boolean; empty: { id: string; name: string }[] }) {
  const shown = rows.slice(0, FOUND_LIMIT);
  const places = new Map<string, Row[]>();
  for (const r of shown) {
    const key = [r.customer?.name, r.site?.name].filter((v, i, all) => v && all.indexOf(v) === i).join(" / ") || "No customer or site";
    places.set(key, [...(places.get(key) ?? []), r]);
  }
  return (
    <>
      <div className="mb-3 flex flex-wrap items-center gap-3">
        <h2 className="text-lg font-semibold text-sd-title">
          {rows.length > FOUND_LIMIT ? `More than ${FOUND_LIMIT}` : rows.length} found for “{q}”
        </h2>
        <form method="get">
          <Button type="submit" variant="ghost">
            Clear
          </Button>
        </form>
      </div>
      {empty.length ? (
        <p className="mb-3 rounded-lg bg-white px-4 py-3 text-[0.875rem] text-sd-text shadow-card">
          {empty.length === 1 ? "A site with nothing kept yet: " : "Sites with nothing kept yet: "}
          {empty.map((s, i) => (
            <span key={s.id}>
              {i ? ", " : ""}
              <Link href={`/passwords?site=${s.id}`} className="font-semibold text-indigo-700 hover:underline">
                {s.name}
              </Link>
            </span>
          ))}
        </p>
      ) : null}
      {rows.length === 0 && !empty.length ? <p className="rounded-lg bg-white p-5 text-[0.875rem] text-sd-text shadow-card">No password matches. Try a part of the site, the server&apos;s name or its IP address.</p> : null}
      {[...places].map(([place, list]) => (
        <section key={place} className="mb-3 rounded-lg bg-white shadow-card" data-place>
          <h3 className="px-4 py-3 text-[0.875rem] font-semibold text-sd-title">{place}</h3>
          <LoginTable rows={list.map(rowOf)} unlocked={unlocked} withKind={Object.fromEntries(list.map((r) => [r.id, r.kind]))} />
        </section>
      ))}
      {rows.length > FOUND_LIMIT ? <p className="text-xs text-sd-muted">The first {FOUND_LIMIT} are listed. Type more to narrow it down.</p> : null}
    </>
  );
}
