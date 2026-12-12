// Phase 341: what the portal's Assets tab lists for one person: everything issued to them, as the
// reference's Assets tab does (assets, loaned assets, consumables and software licences), with the
// assets filtered by whether they confirmed receipt. Only the person's own items; licence keys are
// never read. Server only.
import type { Prisma } from "@/generated/prisma/client";
import { allocated } from "@/lib/consumables";
import { db } from "@/lib/db";

export const ASSET_VIEWS = {
  assets: "My assets",
  loans: "Loaned to me",
  consumables: "Consumables given to me",
  licences: "My software licences",
  // Phase 342: only for a department head, and for a manager allowed to see their team's things.
  department: "My department's assets",
  team: "My team's assets",
} as const;
export type AssetView = keyof typeof ASSET_VIEWS;
export const parseAssetView = (v: unknown): AssetView => (typeof v === "string" && Object.hasOwn(ASSET_VIEWS, v) ? (v as AssetView) : "assets");

/** The receipt filter on the person's assets: the reference filters by acknowledgement status. */
export const RECEIPT_FILTERS = {
  all: "All",
  waiting: "Waiting for you",
  confirmed: "Confirmed",
  disputed: "Not with you",
  none: "Not asked",
} as const;
export type ReceiptFilter = keyof typeof RECEIPT_FILTERS;
export const parseReceipt = (v: unknown): ReceiptFilter => (typeof v === "string" && Object.hasOwn(RECEIPT_FILTERS, v) ? (v as ReceiptFilter) : "all");

const RECEIPT_STATUS: Record<Exclude<ReceiptFilter, "all" | "none">, "PENDING" | "ACCEPTED" | "REJECTED"> = { waiting: "PENDING", confirmed: "ACCEPTED", disputed: "REJECTED" };

/** Whether an asset's latest acknowledgement (or none) passes the receipt filter. Pure. */
export function matchesReceipt(latest: string | null | undefined, filter: ReceiptFilter): boolean {
  if (filter === "all") return true;
  if (filter === "none") return !latest;
  return latest === RECEIPT_STATUS[filter];
}

/**
 * The rule of "My assets": which assets are a person's own right now. Phase 363: the asset audit's
 * questions and answers go by this same rule, so a person is asked about exactly what the view lists.
 */
export const myAssetsWhere = (userId: string) => ({ userId, isDeleted: false }) satisfies Prisma.AssetWhereInput;

/** The same rule for everybody at once: the assets that are on some person's "My assets". */
export const SOMEBODYS_ASSET = { userId: { not: null }, isDeleted: false } satisfies Prisma.AssetWhereInput;

/** The person's assets (lent ones included: lending makes the borrower the holder), with the loan's return date. */
export async function myAssets(userId: string) {
  const [assets, loans] = await Promise.all([
    db.asset.findMany({
      where: myAssetsWhere(userId),
      orderBy: { name: "asc" },
      select: {
        id: true,
        name: true,
        tag: true,
        serialNumber: true,
        assignedAt: true,
        product: { select: { name: true } },
        acknowledgements: { where: { userId }, orderBy: { requestedAt: "desc" }, take: 1, select: { id: true, status: true } },
      },
    }),
    db.assetLoan.findMany({ where: { userId, returnedAt: null, asset: { isDeleted: false } }, select: { assetId: true, dueAt: true, loanedAt: true } }),
  ]);
  const loanOf = new Map(loans.map((l) => [l.assetId, l]));
  return assets.map((a) => ({ ...a, receipt: a.acknowledgements[0] ?? null, loan: loanOf.get(a.id) ?? null }));
}

/**
 * Consumables given to the person: each issue with its later changes, at the amount it gives now;
 * an issue changed down to nothing is left out.
 */
export async function myConsumables(userId: string) {
  const issues = await db.consumableMovement.findMany({
    where: { userId, kind: "ISSUE", correctsId: null },
    orderBy: { createdAt: "desc" },
    select: {
      id: true,
      quantity: true,
      createdAt: true,
      corrections: { select: { quantity: true } },
      consumable: { select: { name: true, unit: true } },
      request: { select: { number: true, kind: true, requesterId: true, createdById: true, isDeleted: true } },
    },
  });
  return issues
    .map((i) => ({
      id: i.id,
      name: i.consumable.name,
      unit: i.consumable.unit,
      quantity: allocated(i),
      issuedAt: i.createdAt,
      // The request it was given for, when that request is the person's own.
      request: i.request && !i.request.isDeleted && (i.request.requesterId === userId || i.request.createdById === userId) ? { number: i.request.number, kind: i.request.kind } : null,
    }))
    .filter((i) => i.quantity > 0);
}

/** How many issues the home's widget lists before it points to the Assets tab for the rest. */
export const HOME_CONSUMABLES = 20;

/**
 * Phase 353: the home widget's share of the Assets tab's consumables view: the newest issues, and
 * how many the view holds in all. Read through myConsumables, so the widget and the view agree on
 * whose issues count, on their amounts and on the request each may name.
 */
export async function homeConsumables(userId: string, take = HOME_CONSUMABLES) {
  const all = await myConsumables(userId);
  return { items: all.slice(0, take), total: all.length };
}

/** Software licences allocated to the person themself (not to a computer they hold). Never the key. */
export async function myLicences(userId: string) {
  const rows = await db.licenseAllocation.findMany({
    where: { userId },
    orderBy: { createdAt: "desc" },
    select: {
      id: true,
      createdAt: true,
      license: { select: { name: true, expiresAt: true, software: { select: { name: true } } } },
    },
  });
  return rows.map((r) => ({ id: r.id, software: r.license.software.name, licence: r.license.name, expiresAt: r.license.expiresAt, allocatedAt: r.createdAt }));
}

/**
 * Phase 342: the reference's extra filters for department heads and reporting managers. Who may see
 * which: the departments the person heads (Setup > Departments), and their direct reports when they
 * may see their reports' requests (the rule of Phase 339's team view). Empty when neither.
 */
export async function oversight(userId: string): Promise<{ departments: { id: string; name: string }[]; reports: string[] }> {
  const [departments, me] = await Promise.all([
    db.department.findMany({ where: { headId: userId }, orderBy: { name: "asc" }, select: { id: true, name: true } }),
    db.user.findUnique({ where: { id: userId }, select: { seesReporteeRequests: true, directReports: { select: { id: true } } } }),
  ]);
  return { departments, reports: me?.seesReporteeRequests ? me.directReports.map((r) => r.id) : [] };
}

/** The views a person gets on the Assets tab: their own four, and the department and team ones they qualify for. */
export const assetViewsFor = (o: { departments: unknown[]; reports: unknown[] }): AssetView[] => [
  "assets",
  "loans",
  "consumables",
  "licences",
  ...(o.departments.length ? (["department"] as const) : []),
  ...(o.reports.length ? (["team"] as const) : []),
];

/** Who has an asset, as the department and team views show it (never the serial number or receipts' comments). */
const OTHERS_SELECT = {
  id: true,
  name: true,
  tag: true,
  userId: true,
  product: { select: { name: true } },
  user: { select: { name: true } },
  department: { select: { name: true } },
  loans: { where: { returnedAt: null }, select: { dueAt: true, department: { select: { name: true } } }, take: 1 },
  acknowledgements: { orderBy: { requestedAt: "desc" }, take: 1, select: { status: true, userId: true } },
} as const;

type OthersRow = { id: string; name: string; tag: string; userId: string | null; product: { name: string }; user: { name: string } | null; department: { name: string } | null; loans: { dueAt: Date; department: { name: string } | null }[]; acknowledgements: { status: string; userId: string }[] };

const toOthers = (a: OthersRow) => {
  const loan = a.loans[0] ?? null;
  return {
    id: a.id,
    name: a.name,
    tag: a.tag,
    product: a.product.name,
    // Lending to a person makes them the holder; a department loan leaves the holder as it was, but the department has it.
    heldBy: loan?.department ? `${loan.department.name} (department)` : (a.user?.name ?? null),
    department: a.department?.name ?? null,
    dueAt: loan?.dueAt ?? null,
    // Only the current holder's answer: an earlier holder's confirmation says nothing about now.
    receipt: a.acknowledgements[0] && a.acknowledgements[0].userId === a.userId ? a.acknowledgements[0].status : null,
  };
};

/**
 * Phase 342: the assets of the departments a person heads: assigned to the department, held by
 * its members, or on loan to it. Read only.
 */
export async function departmentAssets(departmentIds: string[]) {
  if (!departmentIds.length) return [];
  const rows = await db.asset.findMany({
    where: {
      isDeleted: false,
      OR: [{ departmentId: { in: departmentIds } }, { user: { departmentId: { in: departmentIds } } }, { loans: { some: { returnedAt: null, departmentId: { in: departmentIds } } } }],
    },
    orderBy: { name: "asc" },
    select: OTHERS_SELECT,
  });
  return rows.map(toOthers);
}

/** Phase 342: the assets the person's direct reports hold (when they may see their team's things). Read only. */
export async function teamAssets(reportIds: string[]) {
  if (!reportIds.length) return [];
  const rows = await db.asset.findMany({ where: { isDeleted: false, userId: { in: reportIds } }, orderBy: { name: "asc" }, select: OTHERS_SELECT });
  return rows.map(toOthers);
}

/**
 * Phase 363: the asset audit in the portal. While an open audit asks the people who hold its assets
 * to confirm them, each of a person's own assets in it carries a question: do you have it?
 */
export const AUDIT_WORDS = { FOUND: "Audited", MISSING: "Missing" } as const;

/** The audits a holder may answer in: open, and switched on to ask the holders. */
export const ASKING_AUDIT = { status: "OPEN", askHolders: true } as const satisfies Prisma.AssetAuditWhereInput;

/**
 * The items a holder may still answer: not checked yet, or holding a holder's own answer. An item a
 * technician has recorded (a status with no holder beside it) is settled: the technician's mark wins.
 */
export const HOLDER_MAY_ANSWER = { OR: [{ status: "PENDING" }, { holderId: { not: null } }] } satisfies Prisma.AssetAuditItemWhereInput;

export type AuditQuestion = {
  itemId: string;
  assetId: string;
  audit: string;
  /** waiting: the person has not answered; answered: the status is their own answer; recorded: a technician's mark. */
  state: "waiting" | "answered" | "recorded";
  /** The result to show (never for a waiting question, whose status may be a former holder's answer). */
  result: keyof typeof AUDIT_WORDS | null;
  /** The person's own note, only with their own answer. */
  note: string | null;
  answeredAt: Date | null;
};

/** Where one audit item stands for the person looking at it. Pure. */
export function auditQuestionState(item: { status: string; holderId: string | null }, userId: string): AuditQuestion["state"] {
  if (item.status === "PENDING") return "waiting";
  if (item.holderId === userId) return "answered";
  // Someone who held the asset earlier answered; the person who holds it now has not.
  return item.holderId ? "waiting" : "recorded";
}

/**
 * The audit questions on the person's own assets (the assets of "My assets", by its rule), in audits
 * that are open and ask the holders. Nothing else of an audit is read: not its other items, its
 * site or group, its notes, or who started it.
 */
export async function myAuditQuestions(userId: string): Promise<AuditQuestion[]> {
  const items = await db.assetAuditItem.findMany({
    where: { audit: ASKING_AUDIT, asset: myAssetsWhere(userId) },
    orderBy: [{ audit: { createdAt: "asc" } }, { id: "asc" }],
    select: { id: true, assetId: true, status: true, note: true, holderId: true, holderAnsweredAt: true, audit: { select: { name: true } } },
  });
  return items.map((i) => {
    const state = auditQuestionState(i, userId);
    return {
      itemId: i.id,
      assetId: i.assetId,
      audit: i.audit.name,
      state,
      result: state !== "waiting" && (i.status === "FOUND" || i.status === "MISSING") ? i.status : null,
      note: state === "answered" ? i.note : null,
      answeredAt: state === "answered" ? i.holderAnsweredAt : null,
    };
  });
}

/** How many of the person's assets wait for their answer in an audit (each asset once). */
export const auditsWaiting = (questions: AuditQuestion[]) => new Set(questions.filter((q) => q.state === "waiting").map((q) => q.assetId)).size;
