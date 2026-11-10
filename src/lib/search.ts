// Global search across modules. Every group uses its module's own scoping function, so search
// never shows a record the person could not open from that module's list.
import { assetWhereFor } from "@/lib/assets/scope";
import type { CurrentUser } from "@/lib/auth/user-context";
import { changeWhereFor } from "@/lib/changes/scope";
import { ciWhereFor } from "@/lib/cmdb/service";
import { contractWhereFor } from "@/lib/contracts/service";
import { db } from "@/lib/db";
import { scopeFor } from "@/lib/permissions";
import { problemWhereFor } from "@/lib/problems/scope";
import { projectWhereFor } from "@/lib/projects/service";
import { purchaseWhereFor } from "@/lib/purchases/service";
import { releaseWhereFor } from "@/lib/releases/scope";
import { formatRef } from "@/lib/requests/ref";
import { requestWhereFor } from "@/lib/requests/scope";
import { parseReference, prefixFits } from "@/lib/search-ref";
import { getSetting } from "@/lib/settings";
import { searchSolutions, sharedWith, solutionRef } from "@/lib/solutions/service";

export type SearchHit = { ref: string; title: string; href: string; meta?: string };
export type SearchGroup = { key: string; label: string; hits: SearchHit[]; more: boolean; listHref?: string };

const contains = (q: string) => ({ contains: q, mode: "insensitive" as const });

export async function globalSearch(user: CurrentUser, rawQuery: string, perGroup = 6): Promise<SearchGroup[]> {
  const solPrefix = (await getSetting("solutions")).prefix;
  const q = rawQuery.trim().slice(0, 200);
  if (q.length < 2 && !parseReference(q)) return [];
  const ref = parseReference(q);
  const [requestsSettings, itsm, ops] = await Promise.all([getSetting("requests"), getSetting("itsm"), getSetting("operations")]);
  const take = perGroup + 1;
  const byNumber = (prefixes: string[]) => (ref && prefixes.some((p) => prefixFits(ref.prefix, p)) ? [{ number: ref.number }] : []);
  const groups: Promise<SearchGroup | null>[] = [];
  const group = (key: string, label: string, hits: SearchHit[], listHref?: string): SearchGroup => ({ key, label, hits: hits.slice(0, perGroup), more: hits.length > perGroup, listHref });

  const requestScope = requestWhereFor(user, "view");
  if (requestScope) {
    groups.push(
      db.request
        .findMany({
          where: { AND: [requestScope, { OR: [{ subject: contains(q) }, ...byNumber([requestsSettings.incidentPrefix, requestsSettings.servicePrefix])] }] },
          orderBy: { lastActivityAt: "desc" },
          take,
          select: { number: true, kind: true, subject: true, status: { select: { name: true } } },
        })
        .then((rows) =>
          group(
            "requests",
            "Requests",
            rows.map((r) => ({ ref: formatRef(r, requestsSettings), title: r.subject, href: `/requests/${r.number}`, meta: r.status.name })),
            `/requests?view=all&q=${encodeURIComponent(q)}`,
          ),
        ),
    );
  }
  const numbered = <T extends { number: number; title: string }>(
    key: string,
    label: string,
    prefix: string,
    path: string,
    scope: object | null,
    find: (where: object) => Promise<T[]>,
    meta?: (row: T) => string | undefined,
  ) => {
    if (!scope) return;
    groups.push(
      find({ AND: [scope, { isDeleted: false }, { OR: [{ title: contains(q) }, ...byNumber([prefix])] }] }).then((rows) =>
        group(key, label, rows.map((r) => ({ ref: `${prefix}${r.number}`, title: r.title, href: `${path}/${r.number}`, meta: meta?.(r) }))),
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

  if (scopeFor(user.grants, "solutions", "view")) {
    groups.push(
      (async () => {
        const viewer = { id: user.id, groupIds: user.groupIds, canApprove: Boolean(scopeFor(user.grants, "solutions", "approve")) };
        const fromText = (await searchSolutions({ q, limit: take, viewer })).hits;
        const found = ref && prefixFits(ref.prefix, solPrefix) ? await db.solution.findFirst({ where: { number: ref.number, isDeleted: false }, select: { number: true, title: true, status: true, sharedGroupIds: true, authorId: true } }) : null;
        const exact = found && sharedWith(found, viewer) ? found : null;
        const hits = [
          ...(exact ? [{ ref: solutionRef(exact.number, solPrefix), title: exact.title, href: `/solutions/${exact.number}` }] : []),
          ...fromText.filter((h) => h.number !== exact?.number).map((h) => ({ ref: solutionRef(h.number, solPrefix), title: h.title, href: `/solutions/${h.number}` })),
        ];
        return group("solutions", "Solutions", hits, `/solutions?view=all&q=${encodeURIComponent(q)}`);
      })(),
    );
  }

  const assetScope = assetWhereFor(user, "view");
  if (assetScope) {
    groups.push(
      db.asset
        .findMany({
          where: { AND: [assetScope, { isDeleted: false }, { OR: [{ name: contains(q) }, { tag: contains(q) }, { serialNumber: contains(q) }] }] },
          orderBy: { name: "asc" },
          take,
          select: { id: true, name: true, tag: true, product: { select: { name: true } } },
        })
        .then((rows) => group("assets", "Assets", rows.map((a) => ({ ref: a.tag, title: a.name, href: `/assets/${a.id}`, meta: a.product.name })))),
    );
  }
  const ciScope = ciWhereFor(user, "view");
  if (ciScope) {
    groups.push(
      db.ci
        .findMany({ where: { AND: [ciScope, { isDeleted: false }, { name: contains(q) }] }, orderBy: { name: "asc" }, take, select: { id: true, name: true, ciType: { select: { name: true } } } })
        .then((rows) => group("cmdb", "Configuration items", rows.map((c) => ({ ref: c.ciType.name, title: c.name, href: `/cmdb/${c.id}` })))),
    );
  }
  const contractScope = contractWhereFor(user, "view");
  if (contractScope) {
    groups.push(
      db.contract
        .findMany({
          where: { AND: [contractScope, { isDeleted: false }, { OR: [{ name: contains(q) }, ...byNumber([ops.contractPrefix])] }] },
          orderBy: { endDate: "asc" },
          take,
          select: { id: true, number: true, name: true },
        })
        .then((rows) => group("contracts", "Contracts", rows.map((c) => ({ ref: `${ops.contractPrefix}${c.number}`, title: c.name, href: `/contracts/${c.id}` })))),
    );
  }
  const purchaseScope = purchaseWhereFor(user, "view");
  if (purchaseScope) {
    groups.push(
      db.purchaseOrder
        .findMany({
          where: { AND: [purchaseScope, { OR: [{ title: contains(q) }, ...byNumber([ops.purchasePrefix])] }] },
          orderBy: { updatedAt: "desc" },
          take,
          select: { id: true, number: true, title: true },
        })
        .then((rows) => group("purchases", "Purchase orders", rows.map((p) => ({ ref: `${ops.purchasePrefix}${p.number}`, title: p.title, href: `/purchases/${p.id}` })))),
    );
  }
  const projectScope = projectWhereFor(user, "view");
  if (projectScope) {
    groups.push(
      db.project
        .findMany({
          where: { AND: [projectScope, { isDeleted: false }, { OR: [{ title: contains(q) }, ...byNumber([ops.projectPrefix])] }] },
          orderBy: { updatedAt: "desc" },
          take,
          select: { id: true, number: true, title: true },
        })
        .then((rows) => group("projects", "Projects", rows.map((p) => ({ ref: `${ops.projectPrefix}${p.number}`, title: p.title, href: `/projects/${p.id}` })))),
    );
  }
  if (scopeFor(user.grants, "admin.users", "manage")) {
    groups.push(
      db.user
        .findMany({ where: { OR: [{ name: contains(q) }, { email: contains(q) }] }, orderBy: { name: "asc" }, take, select: { id: true, name: true, email: true, userType: true, isActive: true } })
        .then((rows) =>
          group(
            "people",
            "People",
            rows.map((u) => ({ ref: u.userType === "TECHNICIAN" ? "Technician" : "Requester", title: `${u.name} (${u.email})`, href: `/admin/users/${u.id}`, meta: u.isActive ? undefined : "Inactive" })),
          ),
        ),
    );
  }

  const results = (await Promise.all(groups)).filter((g): g is SearchGroup => Boolean(g && g.hits.length));
  // A reference such as "CH-3" puts its module first.
  if (ref?.prefix) {
    const first = results.find((g) => g.hits.some((h) => h.ref.replace(/[^a-z0-9]/gi, "").toUpperCase() === `${ref.prefix}${ref.number}`));
    if (first) return [first, ...results.filter((g) => g !== first)];
  }
  return results;
}
