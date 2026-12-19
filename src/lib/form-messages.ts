// Phase 392: plain messages for a refused field. A schema's own message always wins; these replace
// the validator's technical defaults ("Invalid input: expected string, received null"). Importing
// this module is enough: the setting is shared by the whole process (form.ts and db.ts load it).
import * as z from "zod";

type Check = { _zod?: { def?: { check?: string; minimum?: unknown; error?: (issue: unknown) => unknown } } };
type Schema = { _zod?: { def?: { checks?: Check[] } } };

const textOf = (message: unknown): string | undefined => {
  if (typeof message === "string") return message || undefined;
  const inner = (message as { message?: unknown } | null | undefined)?.message;
  return typeof inner === "string" && inner ? inner : undefined;
};

/**
 * What the field says when it is empty: the message of its own "at least one character" rule, such
 * as "Choose a requester.". A field left empty may reach the schema as null rather than as "".
 */
function emptyMessage(schema: unknown, issue: unknown): string | undefined {
  for (const check of (schema as Schema | undefined)?._zod?.def?.checks ?? []) {
    const def = check?._zod?.def;
    if (def?.check === "min_length" && Number(def.minimum) >= 1 && def.error) return textOf(def.error(issue));
  }
  return undefined;
}

const FORMATS: Record<string, string> = {
  email: "Enter a valid email address.",
  url: "Enter a full address, such as https://example.com.",
  date: "Enter a valid date.",
  datetime: "Enter a valid date and time.",
  time: "Enter a valid time.",
  ipv4: "Enter a valid IP address.",
  ipv6: "Enter a valid IP address.",
};

const items = (n: unknown) => (Number(n) === 1 ? "1" : String(n));

/** The plain message for an issue whose schema gives none; undefined leaves the validator's own. */
export function plainMessage(issue: z.core.$ZodRawIssue): string | undefined {
  switch (issue.code) {
    case "invalid_type":
      if (issue.input === null || issue.input === undefined || issue.input === "") return emptyMessage(issue.inst, issue) ?? "Required.";
      if (issue.expected === "number" || issue.expected === "int") return "Enter a number.";
      if (issue.expected === "date") return "Enter a valid date.";
      return "This value is not valid.";
    case "invalid_value":
      return issue.input === null || issue.input === undefined || issue.input === "" ? "Required." : "Choose one of the options.";
    case "invalid_union":
      return issue.input === null || issue.input === undefined || issue.input === "" ? "Required." : "This value is not valid.";
    case "too_big":
      if (issue.origin === "string") return `Use ${items(issue.maximum)} characters or fewer.`;
      if (issue.origin === "array" || issue.origin === "set") return `Choose ${items(issue.maximum)} or fewer.`;
      if (issue.origin === "number" || issue.origin === "int") return issue.inclusive === false ? `Enter a number below ${issue.maximum}.` : `Enter ${issue.maximum} or less.`;
      return "This value is too large.";
    case "too_small":
      if (issue.origin === "string") return Number(issue.minimum) <= 1 ? "Required." : `Use at least ${items(issue.minimum)} characters.`;
      if (issue.origin === "array" || issue.origin === "set") return Number(issue.minimum) <= 1 ? "Choose at least one." : `Choose at least ${items(issue.minimum)}.`;
      if (issue.origin === "number" || issue.origin === "int") return issue.inclusive === false ? `Enter a number above ${issue.minimum}.` : `Enter ${issue.minimum} or more.`;
      return "This value is too small.";
    case "invalid_format":
      return FORMATS[issue.format] ?? "This value is not in the expected format.";
    default:
      return undefined;
  }
}

z.config({ customError: plainMessage });
