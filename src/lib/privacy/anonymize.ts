// Phase 252: the reference's Privacy Settings, anonymizing a person ("right to be forgotten"):
// the pure parts. Their name is replaced, their own details are cleared, and the fields marked
// as holding personal information (PII) and to be erased lose their values, on the person and on
// the requests they raised, history included. Everything else on those requests stays.
import { randomBytes } from "node:crypto";

/** Addresses no mail can reach (RFC 2606), so a replaced address never mails anyone. */
export const ANONYMIZED_DOMAIN = "anonymized.invalid";
/** What an erased value reads as in history and audit entries. */
export const ERASED = "(erased)";

export const anonymizedEmail = (userId: string) => `anonymized-${userId.toLowerCase()}@${ANONYMIZED_DOMAIN}`;

const LETTERS = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";

/** A replacement name: "Anonymized user" and six letters or digits. */
export function randomName(bytes: Uint8Array = randomBytes(6)) {
  return `Anonymized user ${[...bytes.slice(0, 6)].map((b) => LETTERS[b % LETTERS.length]).join("")}`;
}

/** The person's own details that are cleared (the name and address are replaced). */
export const CLEARED_DETAILS = {
  firstName: null,
  lastName: null,
  phone: null,
  mobile: null,
  jobTitle: null,
  employeeId: null,
  // Phase 480: office, address and other mail address.
  officeLocation: null,
  company: null,
  streetAddress: null,
  city: null,
  state: null,
  postalCode: null,
  country: null,
  otherEmail: null,
  description: null,
  smsEmail: null,
  entraOid: null,
  passwordHash: null,
  totpSecret: null,
  totpEnabledAt: null,
  recoveryCodes: [] as string[],
  // Phase 360: their profile picture (the file itself is removed by the caller).
  avatarKey: null,
  avatarType: null,
  avatarVersion: null,
  isActive: false,
  loginEnabled: false,
  isVip: false,
};

/** Keys of a person's audit entries that hold their details. */
export const USER_DETAIL_KEYS = ["name", "email", "firstName", "lastName", "phone", "mobile", "jobTitle", "employeeId", "officeLocation", "company", "streetAddress", "city", "state", "postalCode", "country", "otherEmail", "description", "smsEmail"] as const;

const isRecord = (v: unknown): v is Record<string, unknown> => Boolean(v) && typeof v === "object" && !Array.isArray(v);
const filled = (v: unknown) => v !== null && v !== undefined && v !== "" && !(Array.isArray(v) && v.length === 0);

/** Field values without the given keys; `erased` lists the keys that held something. */
export function withoutKeys(values: unknown, keys: readonly string[]) {
  const out: Record<string, unknown> = isRecord(values) ? { ...values } : {};
  const erased: string[] = [];
  for (const k of keys) {
    if (!(k in out)) continue;
    if (filled(out[k])) erased.push(k);
    delete out[k];
  }
  return { values: out, erased };
}

type AnswerLike = { id: string; label?: string; value?: unknown };

/** Answers with the given questions' values emptied; `erased` lists the labels of those that held something. */
export function eraseAnswers(answers: unknown, ids: ReadonlySet<string>) {
  if (!Array.isArray(answers)) return { answers: null, erased: [] as string[] };
  const erased: string[] = [];
  const out = (answers as AnswerLike[]).map((a) => {
    if (!isRecord(a) || !ids.has(String(a.id))) return a;
    if (filled(a.value)) erased.push(String(a.label ?? a.id));
    return { ...a, value: "" };
  });
  return { answers: out, erased };
}

type ChangeLike = { field?: unknown; from?: unknown; to?: unknown };

/**
 * A request history entry's changes with the old and new values of the given fields replaced
 * (`cf.<key>` for additional fields, `answer.<id>` and a question's own id for answers). Handles
 * both shapes history uses: a list of changes, or `{ changes: [...] }`. `touched` says whether
 * anything was replaced.
 */
export function scrubFieldChanges(changes: unknown, fields: ReadonlySet<string>) {
  let touched = false;
  const scrubList = (list: unknown[]) =>
    list.map((c) => {
      if (!isRecord(c) || !fields.has(String((c as ChangeLike).field))) return c;
      const next = { ...c };
      for (const side of ["from", "to"] as const) {
        if (filled(next[side]) && next[side] !== ERASED) {
          next[side] = ERASED;
          touched = true;
        }
      }
      return next;
    });
  if (Array.isArray(changes)) return { changes: scrubList(changes), touched };
  if (isRecord(changes) && Array.isArray(changes.changes)) return { changes: { ...changes, changes: scrubList(changes.changes) }, touched };
  return { changes, touched };
}

/** A person's own audit entry with their details (and the erased user fields) replaced. */
export function scrubUserChanges(changes: unknown, fieldKeys: readonly string[] = []) {
  if (!isRecord(changes)) return { changes, touched: false };
  let touched = false;
  const next: Record<string, unknown> = { ...changes };
  for (const k of USER_DETAIL_KEYS) {
    if (filled(next[k]) && next[k] !== ERASED) {
      next[k] = ERASED;
      touched = true;
    }
  }
  if (isRecord(next.customFields)) {
    const cf = { ...next.customFields };
    for (const k of fieldKeys) {
      if (filled(cf[k]) && cf[k] !== ERASED) {
        cf[k] = ERASED;
        touched = true;
      }
    }
    next.customFields = cf;
  }
  return { changes: next, touched };
}
