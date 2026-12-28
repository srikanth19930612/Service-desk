// Phase 513: running an automation. What it finds (./collect) goes to the people chosen for it, each
// getting only the lines that concern them, in as few mails as that takes: people with the same lines
// share one. What was told is marked, so nothing is told twice; what was sent is kept for the page
// "What was sent". The page's preview and its test mail come from the same code.
import type { Prisma } from "@/generated/prisma/client";
import { audit } from "@/lib/audit";
import { db } from "@/lib/db";
import { escapeMail, FONT } from "@/lib/mail/customer-layout";
import { appUrl, enqueueEmail, renderEmailHtml } from "@/lib/mail/outbox";
import type { MailFile } from "@/lib/storage";
import type { BusinessCalendar } from "@/lib/requests/business-hours";
import { loadCalendar } from "@/lib/requests/calendar";
import { conversationForMail } from "@/lib/requests/conversation-mail";
import { groupAddresses } from "@/lib/requests/service";
import { getSetting } from "@/lib/settings";
import { cleanParams, cleanRecipients, kindOf, type AutomationKind, type Params } from "./catalogue";
import { collect, contractKindsOf, type Found, type Item } from "./collect";
import { isDue, nextSlot } from "./schedule";

type Tx = Prisma.TransactionClient | typeof db;
type Person = { id: string; name: string; email: string };
/** One mail: who it goes to and which lines it has. */
export type Letter = { to: Person[]; addresses: string[]; items: Item[] };

const NEWS_DAYS = 7;
const PERSON = { id: true, name: true, email: true } as const;
/**
 * The desk's own people only: technicians, and people of the company's own directory (a director need not be
 * a technician). Never someone of a customer, nor a requester who only once wrote in.
 */
export const OWN = { isActive: true, customerId: null, OR: [{ userType: "TECHNICIAN" }, { entraOid: { not: null } }] } satisfies Prisma.UserWhereInput;

/** The people of the Management list who are still here. */
export async function managementPeople(tx: Tx = db): Promise<Person[]> {
  const { userIds } = await getSetting("managementList", tx);
  if (!userIds.length) return [];
  const people = await tx.user.findMany({ where: { id: { in: userIds }, ...OWN }, select: PERSON });
  return userIds.flatMap((id) => people.filter((p) => p.id === id));
}

/**
 * Who gets which lines. The words on a line (its owner, its technician) say who that is for each one;
 * Management and people named get them all. Someone the desk has already mailed about a line is left
 * out of it. `nobody`: the lines nobody hears about.
 */
async function letters(tx: Tx, kind: AutomationKind, recipients: string[], items: Item[]): Promise<{ letters: Letter[]; nobody: Item[] }> {
  const management = recipients.includes("management") ? await managementPeople(tx) : [];
  const named = recipients.flatMap((r) => (r.startsWith("user:") ? [r.slice(5)] : []));
  const ids = new Set(named);
  for (const i of items) for (const [word, list] of Object.entries(i.who)) if (recipients.includes(word)) for (const id of list) if (id) ids.add(id);
  const people = new Map((await tx.user.findMany({ where: { id: { in: [...ids] }, ...OWN }, select: PERSON })).map((p) => [p.id, p]));
  const groups = new Map<string, string[]>();
  const byAddress = new Map<string, Person>();
  if (recipients.includes("group")) for (const id of new Set(items.map((i) => i.groupId).filter((x): x is string => Boolean(x)))) groups.set(id, await groupAddresses(tx, id));
  // A group's members are people too: named in the list of what was sent, and not told twice.
  // An address of someone who is not the desk's own is left out; one that is nobody's is the group's own mailbox.
  const strangers = new Set<string>();
  if (groups.size) {
    const known = { email: { in: [...groups.values()].flat(), mode: "insensitive" as const } };
    for (const p of await tx.user.findMany({ where: { ...known, ...OWN }, select: PERSON })) byAddress.set(p.email.toLowerCase(), p);
    for (const p of await tx.user.findMany({ where: known, select: { email: true } })) if (!byAddress.has(p.email.toLowerCase())) strangers.add(p.email.toLowerCase());
  }

  const reads = new Map<string, { person: Person | null; address: string; items: Item[] }>();
  const nobody: Item[] = [];
  for (const item of items) {
    const to = new Map<string, Person | null>();
    const add = (p: Person | undefined) => {
      if (p && !item.told?.includes(p.id)) to.set(p.email.toLowerCase(), p);
    };
    for (const p of management) add(p);
    for (const id of named) add(people.get(id));
    for (const [word, list] of Object.entries(item.who)) if (recipients.includes(word)) for (const id of list) if (id) add(people.get(id));
    if (item.groupId) for (const a of groups.get(item.groupId) ?? []) {
        const member = byAddress.get(a.toLowerCase());
        if (member) add(member);
        else if (!strangers.has(a.toLowerCase()) && !to.has(a.toLowerCase())) to.set(a.toLowerCase(), null);
      }
    // Told by the desk already is told: only a line with nobody at all is worth a word.
    if (!to.size && !item.told?.length) nobody.push(item);
    for (const [address, person] of to) {
      const r = reads.get(address) ?? { person, address, items: [] };
      r.items.push(item);
      reads.set(address, r);
    }
  }
  const out = new Map<string, Letter>();
  const put = (key: string, r: { person: Person | null; address: string }, list: Item[]) => {
    const l = out.get(key) ?? { to: [], addresses: [], items: list };
    if (r.person) l.to.push(r.person);
    l.addresses.push(r.address);
    out.set(key, l);
  };
  const place = new Map(items.map((i, n) => [i, n]));
  // What is told at once is one mail a line, with all it has to say; a list is one mail with its lines.
  for (const r of reads.values()) {
    if (kind.timing === "now") for (const i of r.items) put(String(place.get(i)), r, [i]);
    else put(r.items.map((i) => place.get(i)).join(","), r, r.items);
  }
  return { letters: [...out.values()], nobody };
}

const TONES: Record<Item["tone"], string> = { red: "#b91c1c", amber: "#b45309", green: "#15803d", plain: "#374151" };

/** The lines as a table a mail program shows the same everywhere: what, a word about it, and the figure at the right. */
function linesHtml(items: Item[]): string {
  const rows = items
    .map(
      (i) =>
        `<tr><td style="padding:11px 0;border-top:1px solid #e3e6ed;${FONT};font-size:15px;line-height:21px"><a href="${escapeMail(appUrl() + i.link)}" style="color:#1f2937;font-weight:600;text-decoration:none"><span class="ink">${escapeMail(i.title)}</span></a>` +
        `<br><span class="soft" style="font-size:13px;line-height:19px;color:#5f6575">${escapeMail(i.sub)}</span></td>` +
        `<td align="right" valign="top" style="padding:11px 0 11px 14px;border-top:1px solid #e3e6ed;white-space:nowrap;${FONT};font-size:15px;line-height:21px;font-weight:600;color:${TONES[i.tone]}">${escapeMail(i.tag)}</td></tr>`,
    )
    .join("");
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="border-bottom:1px solid #e3e6ed">${rows}</table>`;
}

export type Mail = { subject: string; text: string; html: string; attachments: MailFile[] };

/** One mail in words and in the desk's look. A single line told at once brings its reason and the request's conversation. */
async function write(tx: Tx, kind: AutomationKind, name: string, found: Found, items: Item[]): Promise<Mail> {
  const head = found.headline(items.length);
  const one = kind.timing === "now" && items.length === 1 ? items[0] : null;
  const subject = (one ? `${head}: ${one.title}` : head).slice(0, 250);
  const conversation = one?.requestId ? await conversationForMail(tx, one.requestId) : null;
  const button = one ? { label: "Open it", url: appUrl() + one.link } : { label: found.button.label, url: appUrl() + found.button.path };
  const foot = `Sent by the automation "${name}". An administrator can change it under Automation.`;
  const text = [
    ...(one ? (one.says ?? []) : found.intro ? [found.intro] : []),
    items.map((i) => `${i.title}\n${i.sub}\n${i.tag}\n${appUrl()}${i.link}`).join("\n\n"),
    ...(conversation ? [`The conversation so far:\n\n${conversation.text}`] : []),
    `${button.label}: ${button.url}`,
    foot,
  ].join("\n\n");
  const paragraphs = [
    ...(one ? (one.says ?? []) : found.intro ? [found.intro] : []),
    { html: linesHtml(items) },
    ...(conversation ? [{ html: `<p style="margin:18px 0 6px;${FONT};font-size:15px;line-height:21px;font-weight:600">The conversation so far</p>${conversation.html}` }] : []),
  ];
  return { subject, text, html: renderEmailHtml(head, paragraphs, button, foot), attachments: conversation?.files ?? [] };
}

export type Row = { id: string; kind: string; name: string; params: unknown; recipients: string[]; activatedAt: Date | null; lastRunAt: Date | null };

const LINES_KEPT = 40;

/** Runs one automation now. Returns what was sent; a failure is kept too and thrown on. */
async function run(row: Row, now: Date): Promise<{ mails: number; items: number }> {
  const kind = kindOf(row.kind);
  if (!kind) return { mails: 0, items: 0 };
  const params = cleanParams(kind, row.params);
  // Not further back than a week: it looks every five minutes, and an automation on for years need not read years.
  const since = kind.timing === "now" ? new Date(Math.max((row.activatedAt ?? now).getTime(), now.getTime() - NEWS_DAYS * 86_400_000)) : null;
  try {
    const found = await collect(kind, params, now, since);
    const fresh = since ? found.items.filter((i) => !i.at || i.at >= since) : found.items;
    if (!fresh.length) return { mails: 0, items: 0 };
    const sent = await db.$transaction(
      async (tx) => {
        const recipients = cleanRecipients(kind, row.recipients);
        // Whom each line would go to first: one that nobody hears about is not marked as told.
        const { nobody } = await letters(tx, kind, recipients, fresh);
        const keyed = fresh.filter((i) => i.key && !nobody.includes(i));
        // Marked before it is sent: of two workers at once only one finds a line new.
        const mine = keyed.length ? await tx.automationMark.createManyAndReturn({ data: keyed.flatMap((i) => [i.key!, ...(i.also ?? [])].map((key) => ({ automationId: row.id, key }))), skipDuplicates: true, select: { key: true } }) : [];
        const isNew = new Set(mine.map((m) => m.key));
        const items = fresh.filter((i) => !nobody.includes(i) && (i.key === null || isNew.has(i.key)));
        if (!items.length) return null;
        const post = await letters(tx, kind, recipients, items);
        // Everyone had it from the desk already: told, and nothing to send or to list.
        if (!post.letters.length) return null;
        const people = new Set<string>();
        for (const l of post.letters) {
          const mail = await write(tx, kind, row.name, found, l.items);
          const about = l.items.length === 1 ? l.items[0].entity : undefined;
          await enqueueEmail({ to: l.addresses, subject: mail.subject, text: mail.text, html: mail.html, attachments: mail.attachments, autoReply: "generated", ownThread: true, entityType: about?.type ?? "Automation", entityId: about?.id ?? row.id }, tx);
          for (const p of l.to) people.add(p.name);
          for (const a of l.addresses) if (!l.to.some((p) => p.email.toLowerCase() === a)) people.add(a);
        }
        // The desk's own reminder about these contracts is not sent as well.
        if (kind.key === "contract.ending") for (const i of items) await tx.$executeRaw`UPDATE "ServiceContract" SET "remindedForEnd" = "endDate" WHERE id = ${i.entity!.id}`;
        await tx.automationRun.create({ data: { automationId: row.id, name: row.name, status: "SENT", items: items.length, mails: post.letters.length, people: [...people], lines: items.slice(0, LINES_KEPT).map((i) => `${i.title}: ${i.tag}`.slice(0, 300)) } });
        await tx.automation.update({ where: { id: row.id }, data: { lastSentAt: now } });
        return { mails: post.letters.length, items: items.length };
      },
      { timeout: 60_000, maxWait: 10_000 },
    );
    return sent ?? { mails: 0, items: 0 };
  } catch (err) {
    await noteFailure(row, (err instanceof Error ? err.message : String(err)).slice(0, 1000)).catch(() => undefined);
    throw err;
  }
}

/** Kept in the list once, with the time it last happened: it is tried again every five minutes. */
async function noteFailure(row: { id: string; name: string }, error: string) {
  const last = await db.automationRun.findFirst({ where: { automationId: row.id }, orderBy: { at: "desc" }, select: { id: true, status: true, error: true } });
  if (last?.status === "FAILED" && last.error === error) await db.automationRun.update({ where: { id: last.id }, data: { at: new Date() } });
  else await db.automationRun.create({ data: { automationId: row.id, name: row.name, status: "FAILED", error } });
}

/** The worker's job, every five minutes: what happens now, and the lists whose time has come. One that fails does not hold up the others. */
export async function runDueAutomations(now = new Date()) {
  const rows = await db.automation.findMany({ where: { isActive: true }, orderBy: { createdAt: "asc" } });
  if (!rows.length) return { sent: 0 };
  const calendar = await loadCalendar(null);
  let sent = 0;
  const failed: string[] = [];
  for (const row of rows) {
    const kind = kindOf(row.kind);
    if (!kind) continue;
    if (kind.timing === "list" && !isDue(now, cleanParams(kind, row.params), calendar, row.lastRunAt ?? row.activatedAt)) continue;
    // Claimed by the time it last ran, so two workers do not both send a list.
    const claim = await db.automation.updateMany({ where: { id: row.id, isActive: true, lastRunAt: row.lastRunAt }, data: { lastRunAt: now } });
    if (claim.count !== 1) continue;
    try {
      sent += (await run(row, now)).mails;
    } catch (err) {
      console.error(`[automation] ${row.name}`, err);
      failed.push(row.name);
      // A list that failed is tried again in five minutes.
      if (kind.timing === "list") await db.automation.updateMany({ where: { id: row.id, lastRunAt: now }, data: { lastRunAt: row.lastRunAt } });
    }
  }
  if (failed.length) throw new Error(`Automations that failed: ${failed.join(", ")}`);
  return { sent };
}

/**
 * Settings changed while it is on. What the new settings take in from before is no news: only what came
 * since it last looked is. A list that has gone out today waits for its next time; one that is still to go
 * out today (it is just past its time, or it failed and is tried again) goes out.
 */
export function restartOf(kind: AutomationKind, before: { params: unknown; activatedAt: Date | null; lastRunAt: Date | null }, params: Params, calendar: BusinessCalendar, now = new Date()): { activatedAt?: Date; lastRunAt?: Date } {
  const was = cleanParams(kind, before.params);
  if (JSON.stringify(was) === JSON.stringify(cleanParams(kind, params))) return {};
  if (kind.timing === "now") return { activatedAt: before.lastRunAt ?? before.activatedAt ?? now };
  return isDue(now, was, calendar, before.lastRunAt ?? before.activatedAt) ? {} : { lastRunAt: now };
}

export type Preview = {
  /** For a list: when the first one goes out. */
  next: Date | null;
  /** Lines not told yet, and those it has told already. */
  items: number;
  told: number;
  /** Which ones "now" counts: "right now", "in the last 7 days". */
  span: string;
  mails: number;
  people: string[];
  nobody: number;
  /** Management is chosen, but the list is empty. */
  noManagement: boolean;
};

/** What would be sent if it ran now, with these settings. Sends and marks nothing. `id`: the automation, for what it has told already. */
export async function previewOf(kind: AutomationKind, params: Params, recipients: string[], id: string | null = null, now = new Date()): Promise<Preview> {
  const found = await collect(kind, params, now, null);
  const keys = found.items.flatMap((i) => (i.key ? [i.key] : []));
  const told = new Set(id && kind.timing === "list" && keys.length ? (await db.automationMark.findMany({ where: { automationId: id, key: { in: keys } }, select: { key: true } })).map((m) => m.key) : []);
  const items = found.items.filter((i) => !i.key || !told.has(i.key));
  const chosen = cleanRecipients(kind, recipients);
  const { letters: post, nobody } = await letters(db, kind, chosen, items);
  const people = [...new Set(post.flatMap((l) => [...l.to.map((p) => p.name), ...l.addresses.filter((a) => !l.to.some((p) => p.email.toLowerCase() === a))]))];
  return {
    next: kind.timing === "list" ? nextSlot(now, params, await loadCalendar(null)) : null,
    items: items.length,
    told: told.size,
    span: found.span ?? "right now",
    mails: post.length,
    people,
    nobody: nobody.length,
    noManagement: chosen.includes("management") && !(await managementPeople()).length,
  };
}

/** The mail as it would look now, or null when there is nothing to tell. */
export async function sampleMail(kind: AutomationKind, name: string, params: Params, now = new Date()): Promise<Mail | null> {
  const found = await collect(kind, params, now, null);
  if (!found.items.length) return null;
  return write(db, kind, name, found, kind.timing === "now" ? found.items.slice(-1) : found.items);
}

/** Sends that mail to the person who asks for it, marked as a test. Nobody else hears, and nothing counts as told. */
export async function sendTest(kind: AutomationKind, name: string, params: Params, to: { id: string; email: string }): Promise<boolean> {
  const mail = await sampleMail(kind, name, params);
  if (!mail) return false;
  await enqueueEmail({ to: [to.email], subject: `[Test] ${mail.subject}`.slice(0, 250), text: mail.text, html: mail.html, attachments: mail.attachments, autoReply: "generated", ownThread: true, entityType: "Automation" });
  await audit({ actorId: to.id, action: "automation.test_sent", entityType: "Automation", entityId: kind.key });
  return true;
}

/** The kinds of contract an automation that is on speaks for: the desk's own "ending soon" mail leaves those out. */
export async function contractKindsAutomated(tx: Tx = db): Promise<Set<string>> {
  const kind = kindOf("contract.ending")!;
  const rows = await tx.automation.findMany({ where: { isActive: true, kind: kind.key }, select: { params: true } });
  return new Set(rows.flatMap((r) => contractKindsOf(cleanParams(kind, r.params))));
}

/** Whether an automation that is on tells of visits coming up: the desk's own mail about them stays quiet. */
export const visitsAutomated = async (tx: Tx = db) => (await tx.automation.count({ where: { isActive: true, kind: "visit.coming" } })) > 0;
