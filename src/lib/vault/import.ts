// Phase 512: passwords from Excel, in the desk's one format. The desk gives the workbook (`passwordFormat`), with the
// site and the type to choose from a list and every cell Text, so that Excel changes nothing typed there; and it takes
// only that workbook back. The file is read in memory, checked line by line and never stored. Nothing here returns a
// password to a page: a checked row carries the password for the vault, and `previewOf` is what the page may see.
import { db } from "@/lib/db";
import { xlsx } from "@/lib/xlsx";
import { looksLikeOldExcel, looksLikeZip, readXlsx, XlsxError, type SheetText } from "@/lib/xlsx-read";
import { FORMAT_COLUMNS, type FormatColumn as Column } from "./format";
import { CREDENTIAL_KINDS, kindFromText, KIND_GROUPS, kindLabel, MAX_NOTES_LENGTH, MAX_PASSWORD_LENGTH } from "./kinds";
import type { CredentialInput } from "./service";

export const MAX_VAULT_ROWS = 2000;
export const MAX_VAULT_FILE_BYTES = 5 * 1024 * 1024;

const FILL_SHEET = "Passwords";
const LISTS_SHEET = "Sites and types";

/** The workbook people fill in: one line for each password. `sites`: those the person may add passwords at. */
export function passwordFormat(sites: string[]): Uint8Array {
  const types = KIND_GROUPS.map((g) => CREDENTIAL_KINDS[g.kind]);
  const list = (column: number, rows: number, say: string) => ({ list: { sheet: LISTS_SHEET, column, rows, say } });
  return xlsx([
    {
      name: FILL_SHEET,
      headers: FORMAT_COLUMNS.map((c) => c.label),
      rows: [],
      lines: MAX_VAULT_ROWS,
      columns: FORMAT_COLUMNS.map((c) => ({
        width: c.width,
        text: true,
        ...(c.id === "site" ? list(0, sites.length, "Choose a site from the list. One that is missing is added in the desk first: Passwords, New site.") : c.id === "type" ? list(1, types.length, "Choose a type from the list.") : {}),
      })),
    },
    { name: LISTS_SHEET, headers: ["Sites", "Types"], columns: [{ width: 44 }, { width: 26 }], rows: Array.from({ length: Math.max(sites.length, types.length) }, (_, i) => [sites[i] ?? null, types[i] ?? null]) },
  ]);
}

export type VaultImportRow = {
  line: number;
  /** The sheet it stands on, when the workbook has several. */
  sheet?: string;
  errors: string[];
  /** Said beside the row, but no reason to stop. */
  remarks: string[];
  /** Already in the vault: left as it is. */
  kept: boolean;
  /** Which login that is. */
  keptId?: string;
  /** Kept with another password than the one here. */
  differs?: true;
  /** Said once more in the same file, with the same password: added once. */
  twice?: true;
  customer: string;
  site: string;
  input: CredentialInput & { password: string; notes: string | null };
};

/** What Excel writes for a cell it took for a formula or for a long number: not what was typed. */
const SPOILT_BY_EXCEL = /^(#(NAME\?|VALUE!|REF!|DIV\/0!|N\/A|NULL!|NUM!)|\d(\.\d+)?E\+\d{2,3})$/;

const key = (h: string) => h.trim().toLowerCase().replace(/[^a-z0-9]/g, "");
const columnOf = (heading: string): Column | null => FORMAT_COLUMNS.find((c) => key(c.label) === key(heading))?.id ?? null;
const same = (a: string | null | undefined, b: string | null | undefined) => (a ?? "").trim().toLowerCase() === (b ?? "").trim().toLowerCase();
const quoted = (names: string[]) => names.slice(0, 6).map((n) => `"${n.trim().slice(0, 40)}"`).join(", ") + (names.length > 6 ? " and more" : "");

/**
 * Phase 510: whether two logins with the same name and user name are of one device. A site has
 * thirty switches called "Access switch", each with its own address: those are thirty logins. An
 * address or a host name that one of the two does not give says nothing.
 */
type Device = { hostname: string | null; address: string | null };
const agree = (a: string | null, b: string | null) => !a || !b || same(a, b);
const sameDevice = (a: Device, b: Device) => agree(a.hostname, b.hostname) && agree(a.address, b.address);

const nearly = (a: string, b: string) => {
  const [x, y] = [key(a), key(b)];
  return x.length > 3 && y.length > 3 && (x.includes(y) || y.includes(x));
};

type SheetIn = { name: string; columns: (Column | null)[]; lines: SheetText["rows"] };

/** Checks every line. `siteIds`: for someone whose right reaches only some sites, those sites; null when it reaches all. */
async function checkLines(sheets: SheetIn[], siteIds: readonly string[] | null): Promise<VaultImportRow[]> {
  // Someone limited to some sites is told nothing about what lies outside them: other sites and the
  // logins kept there read as unknown.
  const mine = siteIds ? { in: [...siteIds] } : undefined;
  const [sites, existing] = await Promise.all([
    db.site.findMany({ where: mine ? { id: mine } : {}, select: { id: true, name: true, customer: { select: { id: true, name: true } } } }),
    // An archived one is out of use: the same login in a file is a new one.
    db.credential.findMany({ where: { isArchived: false, siteId: mine ?? { not: null } }, select: { id: true, systemName: true, username: true, siteId: true, hostname: true, address: true } }),
  ]);
  const keyOf = (siteId: string | null, name: string, username: string | null) => [siteId ?? "", name.trim().toLowerCase(), (username ?? "").trim().toLowerCase()].join("|");
  const put = <T,>(map: Map<string, T[]>, id: string, d: T) => void map.set(id, [...(map.get(id) ?? []), d]);
  const inVault = new Map<string, (Device & { id: string })[]>();
  for (const e of existing) put(inVault, keyOf(e.siteId, e.systemName, e.username), e);
  const seen = new Map<string, (Device & { where: string; password: string })[]>();
  const several = sheets.length > 1;
  const rows: VaultImportRow[] = [];

  for (const sheet of sheets) {
    for (const { line, cells, typed } of sheet.lines) {
      const at = (column: Column) => cells[sheet.columns.indexOf(column)] ?? "";
      const text = (column: Column) => at(column).trim() || null;
      const errors: string[] = [];
      const remarks: string[] = [];
      const long = (label: string, value: string | null, max: number) => void (value && value.length > max && errors.push(`${label} is longer than ${max} characters.`));

      const siteName = text("site");
      const site = siteName ? (sites.find((s) => same(s.name, siteName)) ?? null) : null;
      if (!siteName) errors.push("Site is missing.");
      else if (!site && siteIds) errors.push(`"${siteName.slice(0, 80)}" is not one of your sites.`);
      else if (!site) {
        const near = sites.filter((s) => nearly(s.name, siteName));
        errors.push(`No site is named "${siteName.slice(0, 80)}". ${near.length && near.length <= 3 ? `Do you mean ${near.map((s) => `"${s.name}"`).join(" or ")}?` : "Choose it from the list, or add it in the desk first."}`);
      }
      const type = text("type");
      const kind = kindFromText(type);
      if (!type) errors.push("Type is missing.");
      else if (!kind) errors.push(`Type "${type.slice(0, 40)}" is not on the list.`);
      const hostname = text("hostname");
      long("Host name", hostname, 255);
      const systemName = text("name") ?? hostname ?? "";
      if (!systemName) errors.push("Name is missing.");
      long("Name", systemName, 200);
      const address = text("address");
      long("IP address", address, 255);
      const username = text("username");
      long("User name", username, 200);
      const notes = text("notes");
      long("Notes", notes, MAX_NOTES_LENGTH);

      // The password is taken as written, spaces and all.
      const password = at("password");
      const excelHas = typed?.[sheet.columns.indexOf("password")];
      if (!password) errors.push("Password is missing.");
      else if (password.length > MAX_PASSWORD_LENGTH) errors.push(`Password is longer than ${MAX_PASSWORD_LENGTH} characters.`);
      else if (excelHas === "date") errors.push("Excel turned this password into a date. Type it again in the format, where the cells are Text.");
      else if (SPOILT_BY_EXCEL.test(password) || (excelHas === "number" && /^\d{16,}$/.test(password))) errors.push("The password is not what was typed: Excel took it for a formula or a long number. Type it again in the format, where the cells are Text.");
      else {
        if (excelHas === "number") remarks.push("The password is a plain number in Excel. If it began with 0, Excel dropped the 0: check it.");
        if (password !== password.trim()) remarks.push("The password begins or ends with a space. It is kept as written.");
      }

      // The same login twice (in the file, or already kept) is not added again.
      const id = keyOf(site?.id ?? null, systemName, username);
      const device: Device = { hostname, address };
      const alike = site ? (inVault.get(id) ?? []) : [];
      const keptOne = alike.find((d) => sameDevice(d, device));
      if (!keptOne && alike.length) remarks.push("This name and user name is already kept with another host name or IP address: this one is added beside it.");
      const twin = seen.get(id)?.find((d) => sameDevice(d, device));
      let twice = false;
      if (twin && !errors.length) {
        // Said once more with the same password, it is the same login; with another one, only the person knows which is right.
        twice = twin.password === password;
        if (twice) remarks.push(`The same as ${twin.where}: added once.`);
        else errors.push(`${twin.where[0].toUpperCase()}${twin.where.slice(1)} has another password for this one. Keep the line that is right.`);
      }
      if (!twin) put(seen, id, { ...device, where: several ? `line ${line} of "${sheet.name}"` : `line ${line}`, password });
      rows.push({
        line,
        ...(several ? { sheet: sheet.name } : {}),
        errors,
        remarks,
        kept: !!keptOne,
        ...(keptOne ? { keptId: keptOne.id } : {}),
        ...(twice ? { twice: true as const } : {}),
        customer: site?.customer?.name ?? "",
        site: site?.name ?? "",
        input: { systemName, kind: kind ?? "other", customerId: site?.customer?.id ?? null, siteId: site?.id ?? null, hostname, address, username, password, notes },
      });
    }
  }
  return rows;
}

/**
 * Why a sheet's first line is not the format's, or null when it is. What stands there is named only when the line
 * surely holds column names: a sheet without them has somebody's password on its first line.
 */
function notTheFormat(first: string[]): string | null {
  const has = first.map(columnOf);
  if (!has.includes("password")) return "Its first line is not the column names of the format.";
  const missing = FORMAT_COLUMNS.filter((c) => c.needed && !has.includes(c.id)).map((c) => c.label);
  const strange = first.filter((h, i) => h.trim() && !has[i]);
  const double = FORMAT_COLUMNS.filter((c) => has.filter((h) => h === c.id).length > 1).map((c) => c.label);
  const said = [missing.length ? `It has no column ${quoted(missing)}.` : "", strange.length ? `The format has no column ${quoted(strange)}.` : "", double.length ? `It has two columns ${quoted(double)}.` : ""].filter(Boolean);
  return said.length ? said.join(" ") : null;
}

export const USE_THE_FORMAT = "Download the format on this page, copy the lines into it, save it and choose that file.";

/** Reads and checks a workbook. A sheet that is not in the format is left alone and named in `notes`. */
export async function validateVaultWorkbook(bytes: Uint8Array, siteIds: readonly string[] | null): Promise<{ rows: VaultImportRow[]; notes: string[]; error?: string }> {
  const refused = (error: string, notes: string[] = []) => ({ rows: [], notes, error });
  if (!looksLikeZip(bytes) && !looksLikeOldExcel(bytes)) return refused(`This is not an Excel workbook (.xlsx). ${USE_THE_FORMAT}`);
  let sheets: SheetText[];
  try {
    sheets = readXlsx(bytes, MAX_VAULT_ROWS + 1, true);
  } catch (err) {
    if (err instanceof XlsxError) return refused(err.message);
    throw err;
  }
  const notes: string[] = [];
  const read: SheetIn[] = [];
  let empty = false;
  for (const sheet of sheets) {
    // The format's own lists, and the empty sheets Excel likes to add, are nothing to talk about.
    if (same(sheet.name, LISTS_SHEET) || (!sheet.hidden && !sheet.rows.length)) continue;
    if (sheet.hidden) {
      notes.push(`The hidden sheet "${sheet.name}" was not read.`);
      continue;
    }
    const [first, ...lines] = sheet.rows;
    const wrong = notTheFormat(first.cells);
    if (wrong) {
      notes.push(`Sheet "${sheet.name}" is not in the format: not read. ${wrong}`);
      continue;
    }
    if (!lines.length) empty = true;
    else read.push({ name: sheet.name, columns: first.cells.map(columnOf), lines });
  }
  if (!read.length) return empty ? refused("The format is still empty. Write a line for each password under the column names, save the file and choose it again.") : refused(`This file is not in the desk's format. ${USE_THE_FORMAT}`, notes);
  if (read.reduce((n, s) => n + s.lines.length, 0) > MAX_VAULT_ROWS) return refused(`The workbook has more than ${MAX_VAULT_ROWS} lines. Split it and upload the parts.`);
  return { rows: await checkLines(read, siteIds), notes: notes.slice(0, 20) };
}

export type VaultImportPreview = { line: number; sheet: string; systemName: string; kind: string; customer: string; site: string; hostname: string; address: string; username: string; action: "Add" | "Already kept" | "Added once" | "Other password"; /** Kept with another password: which one counts from now on is asked. */ differs: boolean; problems: string[]; remarks: string[] };

/** What the page may show of a checked row: never the password, never the notes. */
export function previewOf(row: VaultImportRow): VaultImportPreview {
  return {
    line: row.line,
    sheet: row.sheet ?? "",
    systemName: row.input.systemName.slice(0, 200),
    kind: kindLabel(row.input.kind),
    customer: row.customer,
    site: row.site,
    hostname: row.input.hostname ?? "",
    address: row.input.address ?? "",
    username: row.input.username ?? "",
    action: row.differs ? "Other password" : row.kept ? "Already kept" : row.twice ? "Added once" : "Add",
    differs: !!row.differs,
    problems: row.errors,
    remarks: row.remarks,
  };
}
