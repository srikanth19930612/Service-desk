// CSV import of assets: validate every row first (nothing is written), then apply all rows in
import { AssetNoticeBatch } from "./notices";
// one transaction, matching existing assets by tag. Users are matched by email and never created.
import { db } from "@/lib/db";
import type { ScopedUser } from "@/lib/requests/scope";
import { csvRecords, CsvError } from "./csv";
import { assetWhereFor } from "./scope";
import { AssetError, createAsset, updateAsset, type AssetActor, type AssetInput } from "./service";

export const IMPORT_COLUMNS = [
  "name",
  "tag",
  "serial number",
  "product",
  "state",
  "user email",
  "site",
  "department",
  "location",
  "vendor",
  "purchase date",
  "purchase cost",
  "warranty expiry",
  "notes",
] as const;
export const MAX_IMPORT_ROWS = 5000;

export type ImportRow = { line: number; input: AssetInput; existingId: string | null; errors: string[] };

const isoDate = (v: string) => (/^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(Date.parse(`${v}T00:00:00Z`)) ? new Date(`${v}T00:00:00Z`) : null);

/** Which CSV column feeds each asset field (normalised header names). */
const COLUMN_OF: Record<string, string> = {
  name: "name",
  tag: "tag",
  serialNumber: "serialnumber",
  productId: "product",
  stateId: "state",
  userId: "useremail",
  siteId: "site",
  departmentId: "department",
  vendorId: "vendor",
  location: "location",
  purchaseDate: "purchasedate",
  purchaseCost: "purchasecost",
  warrantyExpiry: "warrantyexpiry",
  notes: "notes",
};

/**
 * Rows for new assets get every field. Rows that update an existing asset (matched by tag,
 * within the importer's edit scope) change only the fields whose cells are filled in, so a
 * file with a few columns never clears the rest.
 */
export async function validateImport(text: string, user: ScopedUser): Promise<{ rows: ImportRow[]; error?: string }> {
  let parsed;
  try {
    parsed = csvRecords(text, MAX_IMPORT_ROWS);
  } catch (err) {
    if (err instanceof CsvError) return { rows: [], error: err.message };
    throw err;
  }
  const { headers, records } = parsed;
  if (!headers.includes("name") || !headers.includes("product")) return { rows: [], error: "The first line must name the columns, including Name and Product." };
  if (!records.length) return { rows: [], error: "The file has no rows." };

  const byName = async <T extends { id: string; name: string }>(rows: T[]) => new Map(rows.map((r) => [r.name.toLowerCase(), r.id]));
  const [products, states, sites, departments, vendors] = await Promise.all([
    db.product.findMany({ where: { isActive: true }, select: { id: true, name: true } }).then(byName),
    db.assetState.findMany({ where: { isActive: true }, select: { id: true, name: true } }).then(byName),
    db.site.findMany({ select: { id: true, name: true } }).then(byName),
    db.department.findMany({ select: { id: true, name: true } }).then(byName),
    db.vendor.findMany({ select: { id: true, name: true } }).then(byName),
  ]);
  const emails = [...new Set(records.map((r) => r.useremail?.toLowerCase()).filter(Boolean))];
  const users = new Map((await db.user.findMany({ where: { email: { in: emails }, isActive: true }, select: { id: true, email: true } })).map((u) => [u.email, u.id]));
  const tags = records.map((r) => r.tag).filter(Boolean);
  const existing = new Map((await db.asset.findMany({ where: { tag: { in: tags } }, select: { id: true, tag: true, isDeleted: true } })).map((a) => [a.tag, a]));
  const editScope = assetWhereFor(user, "edit");
  const editable = new Set(
    editScope ? (await db.asset.findMany({ where: { AND: [editScope, { tag: { in: tags } }] }, select: { id: true } })).map((a) => a.id) : [],
  );

  const seenTags = new Set<string>();
  const seenSerials = new Set<string>();
  const rows: ImportRow[] = records.map((r, i) => {
    const errors: string[] = [];
    const ref = (map: Map<string, string>, value: string | undefined, label: string) => {
      if (!value) return null;
      const id = map.get(value.toLowerCase());
      if (!id) errors.push(`Unknown ${label} "${value}".`);
      return id ?? null;
    };
    const date = (value: string | undefined, label: string) => {
      if (!value) return null;
      const d = isoDate(value);
      if (!d) errors.push(`${label} must look like 2026-01-31.`);
      return d;
    };
    const found = r.tag ? existing.get(r.tag) : undefined;
    const updating = Boolean(found && !found.isDeleted);
    if (!updating && !r.name) errors.push("Name is empty.");
    if (!updating && !r.product) errors.push("Product is empty.");
    if (updating && !editable.has(found!.id)) errors.push(`Tag ${r.tag} belongs to an asset you cannot edit.`);
    if (r.tag) {
      if (seenTags.has(r.tag)) errors.push(`Tag ${r.tag} appears twice in the file.`);
      seenTags.add(r.tag);
    }
    if (r.serialnumber) {
      if (seenSerials.has(r.serialnumber)) errors.push(`Serial ${r.serialnumber} appears twice in the file.`);
      seenSerials.add(r.serialnumber);
    }
    if (found?.isDeleted) errors.push(`Tag ${r.tag} belongs to an asset in the trash.`);
    const userId = r.useremail ? (users.get(r.useremail.toLowerCase()) ?? null) : null;
    if (r.useremail && !userId) errors.push(`No active user with email ${r.useremail}.`);
    const cost = r.purchasecost ? Number(r.purchasecost) : null;
    if (r.purchasecost && (!Number.isFinite(cost) || cost! < 0)) errors.push("Purchase cost must be a number.");
    const input: AssetInput = {
      name: r.name,
      tag: r.tag || null,
      serialNumber: r.serialnumber || null,
      productId: ref(products, r.product, "product") ?? "",
      stateId: ref(states, r.state, "state"),
      userId,
      siteId: ref(sites, r.site, "site"),
      departmentId: ref(departments, r.department, "department"),
      vendorId: ref(vendors, r.vendor, "vendor"),
      location: r.location || null,
      purchaseDate: date(r.purchasedate, "Purchase date"),
      purchaseCost: cost,
      warrantyExpiry: date(r.warrantyexpiry, "Warranty expiry"),
      notes: r.notes || null,
    };
    if (updating) {
      // Only filled-in cells change an existing asset.
      for (const [field, column] of Object.entries(COLUMN_OF)) {
        if (!r[column]) delete (input as Record<string, unknown>)[field];
      }
    }
    return { line: i + 2, input, existingId: updating ? found!.id : null, errors };
  });
  return { rows };
}

/** Writes every row or none. Returns counts. */
export async function applyImport(rows: ImportRow[], actor: AssetActor, options: { acknowledge?: boolean } = {}) {
  if (rows.some((r) => r.errors.length)) throw new AssetError("Fix the rows with errors first.");
  let created = 0;
  let updated = 0;
  await db.$transaction(
    async (tx) => {
      // One mail per person and rule for the whole import.
      const notices = new AssetNoticeBatch(actor);
      for (const r of rows) {
        try {
          if (r.existingId) {
            await updateAsset(r.existingId, r.input, actor, tx, { acknowledge: Boolean(options.acknowledge), notices });
            updated++;
          } else {
            await createAsset(r.input, actor, tx, { acknowledge: Boolean(options.acknowledge), notices });
            created++;
          }
        } catch (err) {
          if (err instanceof AssetError) throw new AssetError(`Line ${r.line}: ${err.message}`);
          throw err;
        }
      }
      await notices.flush(tx);
    },
    { timeout: 300_000, maxWait: 10_000 },
  );
  return { created, updated };
}
