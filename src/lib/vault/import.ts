// Phase 422: logins from a CSV file. The file is read in memory, checked row by row and written
// all or none; it is never stored. Nothing here returns a password to a page: a checked row
// carries the password for the vault, and `previewOf` is what the page may see.
import { CsvError, parseCsv } from "@/lib/assets/csv";
import { db } from "@/lib/db";
import { kindFromText, kindLabel, MAX_NOTES_LENGTH, MAX_PASSWORD_LENGTH } from "./kinds";
import type { CredentialInput } from "./service";

/**
 * The columns, as the template names them. Only "System name" and "Password" are needed, and a row
 * without a system name takes its host name. A file made before Phase 510 has no "Host name" column.
 */
export const VAULT_IMPORT_COLUMNS = ["Customer", "Site", "System name", "Type", "Host name", "Address", "Port", "User name", "Password", "Notes", "Asset tag", "Change every (days)"] as const;
export const MAX_VAULT_ROWS = 2000;
export const MAX_VAULT_FILE_BYTES = 2 * 1024 * 1024;

export type VaultImportRow = {
  line: number;
  errors: string[];
  /** Said beside the row, but no reason to stop. */
  remarks: string[];
  /** Already in the vault: left as it is. */
  kept: boolean;
  /** Phase 510: the line could not be taken apart safely; nothing of what stands on it is kept or shown. */
  unread?: true;
  customer: string;
  site: string;
  input: CredentialInput & { password: string; notes: string | null };
};

/** Said of a file whose letters cannot be read for certain. */
export const NOT_UTF8 = 'The file is not saved as UTF-8, so a letter such as £ or é in a password would be kept wrongly. In Excel choose File > Save As, the type "CSV UTF-8 (Comma delimited)", and choose the new file here. Nothing was added.';

/**
 * Phase 510: the text of a file, or null when its bytes are not UTF-8. A browser or a server that
 * guesses puts a "?" sign for every letter it cannot read; a password kept that way is wrong, and
 * nobody notices before it is needed.
 */
export function vaultFileText(bytes: ArrayBuffer | Uint8Array): string | null {
  try {
    const text = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
    return text.includes("\u0000") ? null : text;
  } catch {
    return null;
  }
}

/** What Excel writes for a cell it took for a formula or for a long number: not what was typed. */
const SPOILT_BY_EXCEL = /^(#(NAME\?|VALUE!|REF!|DIV\/0!|N\/A|NULL!|NUM!)|\d(\.\d+)?E\+\d{2,3})$/;

const key = (h: string) => h.trim().toLowerCase().replace(/[^a-z0-9]/g, "");
const KEYS = VAULT_IMPORT_COLUMNS.map(key);
/** Other headings people give the same columns. */
const ALSO: Record<string, string> = { ip: "address", ipaddress: "address", host: "hostname", device: "systemname", devicename: "systemname", system: "systemname", devicetype: "type", kind: "type", user: "username" };
const columnKey = (h: string) => ALSO[key(h)] ?? key(h);
const same = (a: string | null | undefined, b: string | null | undefined) => (a ?? "").trim().toLowerCase() === (b ?? "").trim().toLowerCase();

/**
 * Phase 510: whether two logins with the same system and user name are of one device. A site has
 * thirty switches called "Access switch", each with its own address: those are thirty logins. An
 * address or a host name that one of the two does not give says nothing.
 */
type Device = { hostname: string | null; address: string | null };
const agree = (a: string | null, b: string | null) => !a || !b || same(a, b);
const sameDevice = (a: Device, b: Device) => agree(a.hostname, b.hostname) && agree(a.address, b.address);

/**
 * Reads and checks a file. `siteIds`: for someone whose right reaches only their sites, those
 * sites (rows elsewhere are refused); null when it reaches all.
 */
export async function validateVaultImport(text: string, siteIds: readonly string[] | null): Promise<{ rows: VaultImportRow[]; error?: string }> {
  let table: string[][];
  try {
    table = parseCsv(text, MAX_VAULT_ROWS);
  } catch (err) {
    if (err instanceof CsvError) return { rows: [], error: err.message };
    throw err;
  }
  const [header, ...lines] = table;
  if (!header) return { rows: [], error: "The file is empty." };
  const columns = header.map(columnKey);
  // Said by position, never by content: a file with no header line has a login on its first line.
  const unknown = header.flatMap((h, i) => (h.trim() && !KEYS.includes(columnKey(h)) ? [i + 1] : []));
  if (unknown.length) {
    return { rows: [], error: `The first line must be the column names of the template. ${unknown.length === 1 ? "Column" : "Columns"} ${unknown.slice(0, 8).join(", ")}${unknown.length > 8 ? " and more" : ""} of this file ${unknown.length === 1 ? "is" : "are"} not among them.` };
  }
  const twice = KEYS.findIndex((k) => columns.filter((c) => c === k).length > 1);
  if (twice !== -1) return { rows: [], error: `Two columns of this file are the "${VAULT_IMPORT_COLUMNS[twice]}" column. Keep one of them.` };
  for (const needed of [columns.includes("hostname") ? "hostname" : "systemname", "password"]) if (!columns.includes(needed)) return { rows: [], error: `The file has no "${VAULT_IMPORT_COLUMNS[KEYS.indexOf(needed)]}" column.` };
  if (!lines.length) return { rows: [], error: "The file has a header but no rows." };
  const at = (name: string) => columns.indexOf(name);
  const col = Object.fromEntries(KEYS.map((k) => [k, at(k)])) as Record<string, number>;
  const cell = (line: string[], name: string) => (col[name] === -1 ? "" : (line[col[name]] ?? ""));

  // Someone limited to their sites is told nothing about what lies outside them: other sites,
  // other customers, other assets and the logins kept there all read as unknown.
  const mine = siteIds ? { in: [...siteIds] } : undefined;
  const [customers, sites, assets, existing] = await Promise.all([
    db.customer.findMany({ where: mine ? { sites: { some: { id: mine } } } : {}, select: { id: true, name: true, code: true } }),
    db.site.findMany({ where: mine ? { id: mine } : {}, select: { id: true, name: true, customerId: true } }),
    db.asset.findMany({ where: { tag: { in: lines.map((l) => cell(l, "assettag").trim()).filter(Boolean) }, ...(mine ? { siteId: mine } : {}) }, select: { id: true, tag: true } }),
    db.credential.findMany({ where: mine ? { siteId: mine } : {}, select: { systemName: true, username: true, customerId: true, siteId: true, hostname: true, address: true } }),
  ]);
  const keyOf = (customerId: string | null, siteId: string | null, systemName: string, username: string | null) => [customerId ?? "", siteId ?? "", systemName.trim().toLowerCase(), (username ?? "").trim().toLowerCase()].join("|");
  const byName = (map: Map<string, Device[]>, id: string, d: Device) => void map.set(id, [...(map.get(id) ?? []), { hostname: d.hostname, address: d.address }]);
  const inVault = new Map<string, Device[]>();
  for (const e of existing) byName(inVault, keyOf(e.customerId, e.siteId, e.systemName, e.username), e);
  const seen = new Map<string, Device[]>();
  const rows: VaultImportRow[] = [];
  lines.forEach((line, i) => {
    // A comma inside a value that is not in double quotes cuts the value in two and moves the rest of
    // the line on: half a password would be kept, and the other half shown as something else. A letter
    // lost when the file was saved is as bad. Such a line is refused by its number; nothing on it is shown.
    const unread =
      line.length > header.length
        ? `This line has ${line.length} values, but the first line names ${header.length} columns. A value with a comma in it must stand in double quotes; Excel does that by itself.`
        : line.some((c) => c.includes("\ufffd"))
          ? "A letter on this line was lost when the file was saved. Type it again in the spreadsheet and save it as CSV UTF-8."
          : null;
    if (unread) {
      rows.push({ line: i + 2, errors: [unread], remarks: [], kept: false, unread: true, customer: "", site: "", input: { systemName: "", kind: "other", password: "", notes: null } });
      return;
    }
    const errors: string[] = [];
    const remarks: string[] = [];
    const text = (name: string) => cell(line, name).trim();
    const hostname = text("hostname") || null;
    if (hostname && hostname.length > 255) errors.push("Host name is longer than 255 characters.");
    const systemName = text("systemname") || (hostname ?? "");
    if (!systemName) errors.push("System name is missing.");
    else if (systemName.length > 200) errors.push("System name is longer than 200 characters.");
    // The password is taken as written, spaces and all.
    const password = cell(line, "password");
    if (!password) errors.push("Password is missing.");
    else if (password.length > MAX_PASSWORD_LENGTH) errors.push(`Password is longer than ${MAX_PASSWORD_LENGTH} characters.`);
    else if (SPOILT_BY_EXCEL.test(password)) errors.push("The password is not what was typed: Excel took it for a formula or a long number. Make the Password column Text and type it again.");
    const notes = text("notes") || null;
    if (notes && notes.length > MAX_NOTES_LENGTH) errors.push(`Notes are longer than ${MAX_NOTES_LENGTH} characters.`);

    const customerName = text("customer");
    const customer = customerName ? customers.find((c) => same(c.name, customerName) || (c.code && same(c.code, customerName))) : null;
    if (customerName && !customer) errors.push(`No customer is named "${customerName.slice(0, 80)}". Add it in Setup > Customers first, or correct the name.`);
    const siteName = text("site");
    const named = siteName ? sites.filter((s) => same(s.name, siteName)) : [];
    const site = named.find((s) => !customer || !s.customerId || s.customerId === customer.id) ?? null;
    if (siteName && !named.length) errors.push(`No site is named "${siteName.slice(0, 80)}".`);
    else if (siteName && !site) errors.push(`The site "${siteName.slice(0, 80)}" belongs to another customer.`);
    if (siteIds && (!site || !siteIds.includes(site.id))) errors.push("You may add logins only at your own sites: name one of them in the Site column.");

    const typed = text("type");
    const kind = kindFromText(typed);
    if (typed && !kind) remarks.push(`Type "${typed.slice(0, 40)}" is not one of the kinds: kept as ${kindLabel("other")}.`);
    const portText = text("port");
    const port = portText ? Number(portText) : null;
    if (port !== null && (!Number.isInteger(port) || port < 1 || port > 65535)) errors.push("Port is not a number from 1 to 65535.");
    const daysText = text("changeeverydays");
    const rotateEveryDays = daysText ? Number(daysText) : null;
    if (rotateEveryDays !== null && (!Number.isInteger(rotateEveryDays) || rotateEveryDays < 1 || rotateEveryDays > 3650)) errors.push("Change every (days) is not a number from 1 to 3650.");
    const address = text("address") || null;
    if (address && address.length > 255) errors.push("Address is longer than 255 characters.");
    const username = text("username") || null;
    if (username && username.length > 200) errors.push("User name is longer than 200 characters.");
    const tag = text("assettag");
    const asset = tag ? assets.find((a) => same(a.tag, tag)) : null;
    if (tag && !asset) errors.push(`No asset has the tag "${tag.slice(0, 60)}".`);

    const customerId = customer?.id ?? site?.customerId ?? null;
    const siteId = site?.id ?? null;
    // The same login twice (in the file, or already kept) is not added again.
    const id = keyOf(customerId, siteId, systemName, username);
    const device: Device = { hostname, address };
    const alike = inVault.get(id) ?? [];
    const kept = alike.some((d) => sameDevice(d, device));
    if (!kept && alike.length) remarks.push("This system and user name is already kept with another host name or address: this one is added beside it.");
    if (!kept && !errors.length && seen.get(id)?.some((d) => sameDevice(d, device))) errors.push("The same system and user name is on an earlier line of this file.");
    byName(seen, id, device);
    rows.push({
      line: i + 2,
      errors,
      remarks,
      kept,
      customer: customer?.name ?? "",
      site: site?.name ?? "",
      input: { systemName, kind: kind ?? "other", customerId, siteId, assetId: asset?.id ?? null, hostname, address, port, username, rotateEveryDays, password, notes },
    });
  });
  return { rows };
}

export type VaultImportPreview = { line: number; systemName: string; kind: string; customer: string; site: string; hostname: string; address: string; username: string; action: "Add" | "Already kept"; problems: string[]; remarks: string[] };

/** What the page may show of a checked row: never the password, never the notes. */
export function previewOf(row: VaultImportRow): VaultImportPreview {
  return {
    line: row.line,
    systemName: row.input.systemName.slice(0, 200),
    kind: row.unread ? "" : kindLabel(row.input.kind),
    customer: row.customer,
    site: row.site,
    hostname: row.input.hostname ?? "",
    address: row.input.address ? `${row.input.address}${row.input.port ? `:${row.input.port}` : ""}` : "",
    username: row.input.username ?? "",
    action: row.kept ? "Already kept" : "Add",
    problems: row.errors,
    remarks: row.remarks,
  };
}

/** The template: the header and one made-up row. */
export const VAULT_IMPORT_TEMPLATE = `${VAULT_IMPORT_COLUMNS.join(",")}\r\nAcme Industries,Acme Plant 1,Core firewall,Firewall,FW-PLANT1,10.0.0.1,443,admin,Example-Passw0rd!,Enable secret is in the safe,,90\r\n`;