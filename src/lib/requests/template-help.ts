// Phase 361: a request template's help card. An administrator writes a title and a body on the
// template; the portal's new-request form for that template shows them as a card the requester can
// collapse and open again. Plain text: the body's line breaks are kept, nothing in it is markup.
// Stored in two nullable columns of RequestTemplate (helpTitle, helpBody); both null: no card. Pure.

export const HELP_TITLE_MAX = 120;
export const HELP_BODY_MAX = 4000;

export type HelpCard = { title: string; body: string };

/** Text as it is stored: line breaks as "\n", no space around it. */
const clean = (v: string | null) => (v ?? "").replace(/\r\n?/g, "\n").trim();

/** The card a template shows: both parts, or none. */
export function helpCardOf(template: { helpTitle?: string | null; helpBody?: string | null } | null | undefined): HelpCard | null {
  const title = clean(template?.helpTitle ?? null);
  const body = clean(template?.helpBody ?? null);
  return title && body ? { title, body } : null;
}

/**
 * The card a template page posted ("helpTitle", "helpBody"): `card` is undefined when the page
 * posted neither field (keep what is stored), null when both are empty (no card), else the card.
 * A title without a body, a body without a title, or either one too long is an error against its
 * own field: nothing is cut short.
 */
export function readHelpCard(get: (name: string) => string | null): { card: HelpCard | null | undefined; errors: Record<string, string[]> } {
  const errors: Record<string, string[]> = {};
  if (get("helpTitle") === null && get("helpBody") === null) return { card: undefined, errors };
  const title = clean(get("helpTitle")).replace(/\s*\n\s*/g, " ");
  const body = clean(get("helpBody"));
  if (!title && !body) return { card: null, errors };
  if (!title) errors.helpTitle = ["Give the help card a title, or clear its text."];
  else if (title.length > HELP_TITLE_MAX) errors.helpTitle = [`The help card's title can be up to ${HELP_TITLE_MAX} characters.`];
  if (!body) errors.helpBody = ["Write the help card's text, or clear its title."];
  else if (body.length > HELP_BODY_MAX) errors.helpBody = [`The help card's text can be up to ${HELP_BODY_MAX} characters.`];
  return { card: { title, body }, errors };
}
