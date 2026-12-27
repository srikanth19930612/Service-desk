// Global search across modules. Every group uses its module's own scoping function, so search
// never shows a record the person could not open from that module's list.
// Phase 405: one module alone when asked, field filters on requests (search-filters.ts), archived
// requests in a group of their own, consumables, software and maintenance, and for every group the
// address of its module's list with the same words ("Show all").
import { softwareHref } from "@/lib/assets/software-filter";
import { assetWhereFor } from "@/lib/assets/scope";
import type { CurrentUser } from "@/lib/auth/user-context";
import { changeWhereFor } from "@/lib/changes/scope";
import { ciWhereFor } from "@/lib/cmdb/service";
import { consumableWhereFor } from "@/lib/consumables";
import { contractListHref } from "@/lib/contracts/list-filter";
import { contractWhereFor } from "@/lib/contracts/service";
import { db } from "@/lib/db";
import type { MaintenanceKind, Prisma } from "@/generated/prisma/client";
import { MAINTENANCE_MODULES, maintenanceRef, MODULE_KIND, prefixesOf, type MaintenanceModule } from "@/lib/maintenance/list";
import { scheduleWhereFor } from "@/lib/maintenance/scope";
import { scopeFor } from "@/lib/permissions";
import { problemWhereFor } from "@/lib/problems/scope";
import { projectWhereFor } from "@/lib/projects/service";
import { purchaseWhereFor } from "@/lib/purchases/service";
import { releaseWhereFor } from "@/lib/releases/scope";
import { appToday } from "@/lib/requests/created-span";
import { DEFAULT_COLUMNS, listQuery, parseColumns } from "@/lib/requests/list-columns";
import { buildListWhere, columnSearchParam, parseListParams } from "@/lib/requests/queries";
import { formatRef } from "@/lib/requests/ref";
import { type FilterColumn, hasFilters, type ParsedSearch, parseSearchFilters } from "@/lib/search-filters";
import { canSearchModule, moduleTakesFilters, searchModuleOf, type SearchModuleKey } from "@/lib/search-modules";
import { parseReference, prefixFits } from "@/lib/search-ref";
import { getSetting } from "@/lib/settings";
import { searchSolutions, sharedWith, solutionRef } from "@/lib/solutions/service";

export type SearchHit = { ref: string; title: string; href: string; meta?: string };
/** Phase 405: a module's list with the search's words, when the module has more than one list (a kind, a type of person). */
export type SearchLink = { label: string; href: string };
export type SearchGroup = { key: string; label: string; hits: SearchHit[]; more: boolean; listHref?: string; listLinks?: SearchLink[] };

/** Phase 405: `module` searches one module alone (a key of SEARCH_MODULES); `now` is the clock the day filters count from. */
export type SearchOptions = { module?: string; now?: Date };
export type SearchOutcome = {
  groups: SearchGroup[];
  /** The field filters as read: what was applied, and what could not be read. */
  parsed: ParsedSearch;
  /** The module searched alone, "" for every module. */
  module: SearchModuleKey | "";
  /** True when the query has field filters and the chosen module does not take them: nothing was searched. */
  filtersUnused: boolean;
};

const contains = (q: string) => ({ contains: q, mode: "insensitive" as const });
const enc = encodeURIComponent;

/** The search's groups alone; see searchEverything for the rules. */
export async function globalSearch(user: CurrentUser, rawQuery: string, perGroup = 6, options: SearchOptions = {}): Promise<SearchGroup[]> {
  return (await searchEverything(user, rawQuery, perGroup, options)).groups;
}

/**
 * Searches the modules the person may view, or the one module asked for. A module the person may
 * not view, or one that does not exist, gives nothing: asking for it never widens the search.
 * With field filters in the query only the modules that understand them (requests, live and
 * archived) are searched, and a filter that cannot be read searches nothing.
 */
export async function searchEverything(user: CurrentUser, rawQuery: string, perGroup = 6, options: SearchOptions = {}): Promise<SearchOutcome> {
  const q = rawQuery.trim().slice(0, 200);
  const now = options.now ?? new Date();
  const parsed = parseSearchFilters(q, appToday(now));
  const filtered = hasFilters(parsed);
  const asked = options.module ?? "";
  const only = searchModuleOf(asked);
  const outcome = (groups: SearchGroup[], filtersUnused = false): SearchOutcome => ({ groups, parsed, module: only, filtersUnused });
  if (asked && (!only || !canSearchModule(user.grants, only))) return outcome([]);
  if (parsed.errors.length) return outcome([]);
  const words = parsed.words;
  const ref = parseReference(words);
  // Filters alone are a search; words alone need two letters or a reference.
  if (!filtered && words.length < 2 && !ref) return outcome([]);
  if (filtered && only && !moduleTakesFilters(only)) return outcome([], true);
  const wants = (key: SearchModuleKey) => (!only || only === key) && (!filtered || moduleTakesFilters(key));

  const [requestsSettings, itsm, ops] = await Promise.all([getSetting("requests"), getSetting("itsm"), getSetting("operations")]);
  const take = perGroup + 1;
  const byNumber = (prefixes: string[]) => (ref && prefixes.some((p) => prefixFits(ref.prefix, p)) ? [{ number: ref.number }] : []);
  const groups: Promise<SearchGroup | null>[] = [];
  const group = (key: SearchModuleKey, label: string, hits: SearchHit[], listHref?: string, listLinks?: SearchLink[]): SearchGroup => ({
    key,
    label,
    hits: hits.slice(0, perGroup),
    more: hits.length > perGroup,
    listHref,
    ...(listLinks?.length ? { listLinks } : {}),
  });

  // Requests, live and archived: the request list's own conditions (its scope, the view, the
  // column searches and the created days the filters set), with every "updated during" range
  // lifted, so the list the link opens holds what is found here.
  const requestGroup = (key: "requests" | "archived", label: string, view: "all" | "archived") => {
    if (!wants(key)) return;
    const address: Record<string, string> = { view, range: "all" };
    for (const [column, value] of Object.entries(parsed.cs)) address[columnSearchParam(column as FilterColumn)] = value;
    if (parsed.created) address.created = parsed.created;
    const params = parseListParams(address);
    const listWhere = buildListWhere(user, params, now);
    if (!listWhere) return;
    // The words are looked for in the subject and as a number; a requester only through "requester:".
    const text: Prisma.RequestWhereInput[] = words ? [{ OR: [{ subject: contains(words) }, ...byNumber([requestsSettings.incidentPrefix, requestsSettings.servicePrefix])] }] : [];
    // A filter on a column the list does not show by default brings that column, so its search box shows the filter.
    const cols = parseColumns([...DEFAULT_COLUMNS, ...Object.keys(parsed.cs)]);
    groups.push(
      db.request
        .findMany({
          where: { AND: [listWhere, ...text] },
          orderBy: { lastActivityAt: "desc" },
          take,
          select: { number: true, kind: true, subject: true, status: { select: { name: true } } },
        })
        .then((rows) =>
          group(
            key,
            label,
            rows.map((r) => ({ ref: formatRef(r, requestsSettings), title: r.subject, href: `/requests/${r.number}`, meta: r.status.name })),
            `/requests${listQuery(params, { q: words }, cols)}`,
          ),
        ),
    );
  };
  requestGroup("requests", "Requests", "all");
  requestGroup("archived", "Archived requests", "archived");

  const numbered = <T extends { number: number; title: string }>(
    key: "problems" | "changes" | "releases",
    label: string,
    prefix: string,
    path: string,
    scope: object | null,
    find: (where: object) => Promise<T[]>,
    meta?: (row: T) => string | undefined,
  ) => {
    if (!scope || !wants(key)) return;
    groups.push(
      find({ AND: [scope, { isDeleted: false }, { OR: [{ title: contains(words) }, ...byNumber([prefix])] }] }).then((rows) =>
        group(key, label, rows.map((r) => ({ ref: `${prefix}${r.number}`, title: r.title, href: `${path}/${r.number}`, meta: meta?.(r) })), `${path}?view=all&q=${enc(words)}`),
      ),
    );
  };
  numbered("problems", "Problems", itsm.problemPrefix, "/problems", problemWhereFor(user, "view"), (where) =>
    db.problem.findMany({ where, orderBy: { updatedAt: "desc" }, take, select: { number: true, title: true } }),
  );
  numbered("changes", "Changes", itsm.changePrefix, "/changes", changeWhereFor(user, "view"), (where) =>
    db.change.findMany({ where, orderBy: { updatedAt: "desc" }, take, select: { number: true, title: true } }),
  );
  numbered("releases", "Releases", itsm.releasePrefix, "/releases", releaseWhereFor(user, "view"), (where) =>
    db.release.findMany({ where, orderBy: { updatedAt: "desc" }, take, select: { number: true, title: true } }),
  );

  if (wants("solutions") && scopeFor(user.grants, "solutions", "view")) {
    groups.push(
      (async () => {
        const solPrefix = (await getSetting("solutions")).prefix;
        const viewer = { id: user.id, groupIds: user.groupIds, canApprove: Boolean(scopeFor(user.grants, "solutions", "approve")) };
        const fromText = (await searchSolutions({ q: words, limit: take, viewer })).hits;
        const found = ref && prefixFits(ref.prefix, solPrefix) ? await db.solution.findFirst({ where: { number: ref.number, isDeleted: false }, select: { number: true, title: true, status: true, sharedGroupIds: true, authorId: true } }) : null;
        const exact = found && sharedWith(found, viewer) ? found : null;
        const hits = [
          ...(exact ? [{ ref: solutionRef(exact.number, solPrefix), title: exact.title, href: `/solutions/${exact.number}` }] : []),
          ...fromText.filter((h) => h.number !== exact?.number).map((h) => ({ ref: solutionRef(h.number, solPrefix), title: h.title, href: `/solutions/${h.number}` })),
        ];
        // The solution list searches words, not numbers: no link when only the number found the solution.
        const listed = !exact || fromText.some((h) => h.number === exact.number);
        return group("solutions", "Solutions", hits, listed ? `/solutions?view=all&q=${enc(words)}` : undefined);
      })(),
    );
  }

  const assetScope = wants("assets") ? assetWhereFor(user, "view") : null;
  if (assetScope) {
    groups.push(
      db.asset
        .findMany({
          where: { AND: [assetScope, { isDeleted: false }, { OR: [{ name: contains(words) }, { tag: contains(words) }, { serialNumber: contains(words) }] }] },
          orderBy: { name: "asc" },
          take,
          select: { id: true, name: true, tag: true, product: { select: { name: true } } },
        })
        .then((rows) => group("assets", "Assets", rows.map((a) => ({ ref: a.tag, title: a.name, href: `/assets/${a.id}`, meta: a.product.name })), `/assets?q=${enc(words)}`)),
    );
  }

  // Phase 405: stock kept by count, as its list finds it (name or category), within the person's assets scope.
  const consumableScope = wants("consumables") ? consumableWhereFor(user, "view") : null;
  if (consumableScope) {
    groups.push(
      db.consumable
        .findMany({
          where: { AND: [consumableScope, { OR: [{ name: contains(words) }, { category: contains(words) }] }] },
          orderBy: [{ isActive: "desc" }, { name: "asc" }],
          take,
          select: { id: true, name: true, category: true, isActive: true },
        })
        .then((rows) =>
          group(
            "consumables",
            "Consumables",
            rows.map((c) => ({ ref: c.category ?? "Consumable", title: c.name, href: `/assets/consumables/${c.id}`, meta: c.isActive ? undefined : "Inactive" })),
            `/assets/consumables?q=${enc(words)}`,
          ),
        ),
    );
  }

  // Phase 405: software titles and licences, for anyone who may view assets (the software pages'
  // own rule). Names only: a licence key is never matched, read or returned here.
  if (wants("software") && scopeFor(user.grants, "assets", "view")) {
    groups.push(
      (async () => {
        const [titles, licences] = await Promise.all([
          db.software.findMany({ where: { isActive: true, name: contains(words) }, orderBy: { name: "asc" }, take, select: { id: true, name: true } }),
          db.softwareLicense.findMany({
            where: { OR: [{ name: contains(words) }, { software: { name: contains(words) } }] },
            orderBy: { name: "asc" },
            take,
            select: { id: true, name: true, software: { select: { name: true } } },
          }),
        ]);
        // A title has no page of its own: its link opens the software page narrowed to it.
        const hits: SearchHit[] = [
          ...titles.map((t) => ({ ref: "Title", title: t.name, href: softwareHref({ q: t.name }) })),
          ...licences.map((l) => ({ ref: "Licence", title: l.name, href: `/assets/software/licenses/${l.id}`, meta: l.software.name })),
        ];
        return group("software", "Software", hits, softwareHref({ q: words }));
      })(),
    );
  }

  const ciScope = wants("cmdb") ? ciWhereFor(user, "view") : null;
  if (ciScope) {
    groups.push(
      db.ci
        .findMany({ where: { AND: [ciScope, { isDeleted: false }, { name: contains(words) }] }, orderBy: { name: "asc" }, take, select: { id: true, name: true, ciType: { select: { name: true } } } })
        .then((rows) => group("cmdb", "Configuration items", rows.map((c) => ({ ref: c.ciType.name, title: c.name, href: `/cmdb/${c.id}` })), `/cmdb?q=${enc(words)}`)),
    );
  }
  const contractScope = wants("contracts") ? contractWhereFor(user, "view") : null;
  if (contractScope) {
    groups.push(
      db.contract
        .findMany({
          where: { AND: [contractScope, { isDeleted: false }, { OR: [{ name: contains(words) }, ...byNumber([ops.contractPrefix])] }] },
          orderBy: { endDate: "asc" },
          take,
          select: { id: true, number: true, name: true },
        })
        .then((rows) =>
          group("contracts", "Contracts", rows.map((c) => ({ ref: `${ops.contractPrefix}${c.number}`, title: c.name, href: `/contracts/${c.id}` })), contractListHref("all", { q: words })),
        ),
    );
  }
  const purchaseScope = wants("purchases") ? purchaseWhereFor(user, "view") : null;
  if (purchaseScope) {
    groups.push(
      db.purchaseOrder
        .findMany({
          where: { AND: [purchaseScope, { OR: [{ title: contains(words) }, ...byNumber([ops.purchasePrefix])] }] },
          orderBy: { updatedAt: "desc" },
          take,
          select: { id: true, number: true, title: true },
        })
        .then((rows) =>
          group("purchases", "Purchase orders", rows.map((p) => ({ ref: `${ops.purchasePrefix}${p.number}`, title: p.title, href: `/purchases/${p.id}` })), `/purchases?view=all&q=${enc(words)}`),
        ),
    );
  }

  // Phase 405: maintenance schedules. Their numbers run per kind (a request, a change and a task
  // schedule can each be number 1), so a reference is matched with the prefix of its kind, and the
  // list, which shows one kind at a time, is linked once per kind that has a match.
  const schedules = scheduleWhereFor(user, "view");
  if (wants("maintenance") && schedules) {
    groups.push(
      (async () => {
        const prefixes = prefixesOf(await getSetting("maintenance"));
        const kinds = Object.keys(prefixes) as MaintenanceKind[];
        const numberOf = ref ? kinds.filter((k) => prefixFits(ref.prefix, prefixes[k])).map((k) => ({ kind: k, number: ref.number })) : [];
        const where: Prisma.MaintenanceScheduleWhereInput = { AND: [schedules, { OR: [{ name: contains(words) }, { subject: contains(words) }, ...numberOf] }] };
        const [rows, perKind] = await Promise.all([
          db.maintenanceSchedule.findMany({ where, orderBy: [{ kind: "asc" }, { number: "desc" }], take, select: { id: true, kind: true, number: true, name: true, isActive: true } }),
          db.maintenanceSchedule.groupBy({ by: ["kind"], where, _count: { _all: true } }),
        ]);
        const found = new Set(perKind.map((k) => k.kind));
        const links = (Object.keys(MAINTENANCE_MODULES) as MaintenanceModule[])
          .filter((m) => found.has(MODULE_KIND[m]))
          .map((m) => ({ label: `${MAINTENANCE_MODULES[m]} maintenance`, href: `/maintenance?module=${m}&q=${enc(words)}` }));
        return group(
          "maintenance",
          "Maintenance",
          rows.map((m) => ({ ref: maintenanceRef(m, prefixes), title: m.name, href: `/maintenance/${m.id}`, meta: m.isActive ? undefined : "Suspended" })),
          undefined,
          links,
        );
      })(),
    );
  }

  const projectScope = wants("projects") ? projectWhereFor(user, "view") : null;
  if (projectScope) {
    groups.push(
      db.project
        .findMany({
          where: { AND: [projectScope, { isDeleted: false }, { OR: [{ title: contains(words) }, ...byNumber([ops.projectPrefix])] }] },
          orderBy: { updatedAt: "desc" },
          take,
          select: { id: true, number: true, title: true },
        })
        .then((rows) =>
          group("projects", "Projects", rows.map((p) => ({ ref: `${ops.projectPrefix}${p.number}`, title: p.title, href: `/projects/${p.id}` })), `/projects?view=all&q=${enc(words)}`),
        ),
    );
  }
  if (wants("people") && scopeFor(user.grants, "admin.users", "manage")) {
    groups.push(
      (async () => {
        const where: Prisma.UserWhereInput = { OR: [{ name: contains(words) }, { email: contains(words) }] };
        const [rows, perType] = await Promise.all([
          db.user.findMany({ where, orderBy: { name: "asc" }, take, select: { id: true, name: true, email: true, userType: true, isActive: true } }),
          db.user.groupBy({ by: ["userType"], where, _count: { _all: true } }),
        ]);
        // Setup lists technicians and requesters apart (technicians when the address names no type).
        const has = (type: string) => perType.some((t) => t.userType === type);
        const links = [
          ...(has("TECHNICIAN") ? [{ label: "Technicians", href: `/admin/users?q=${enc(words)}` }] : []),
          ...(has("REQUESTER") ? [{ label: "Requesters", href: `/admin/users?type=REQUESTER&q=${enc(words)}` }] : []),
        ];
        return group(
          "people",
          "People",
          rows.map((u) => ({ ref: u.userType === "TECHNICIAN" ? "Technician" : "Requester", title: `${u.name} (${u.email})`, href: `/admin/users/${u.id}`, meta: u.isActive ? undefined : "Inactive" })),
          undefined,
          links,
        );
      })(),
    );
  }

  const results = (await Promise.all(groups)).filter((g): g is SearchGroup => Boolean(g && g.hits.length));
  // A reference such as "CH-3" puts its module first.
  if (ref?.prefix) {
    const first = results.find((g) => g.hits.some((h) => h.ref.replace(/[^a-z0-9]/gi, "").toUpperCase() === `${ref.prefix}${ref.number}`));
    if (first) return outcome([first, ...results.filter((g) => g !== first)]);
  }
  return outcome(results);
}
