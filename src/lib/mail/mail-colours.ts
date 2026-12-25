// Phase 441: the two colours of the mails to customers. The main one is the banner and the button, so
// white words must read well on it; the mark is the stage a request is at, a bar on white. Pure.

/** The organisation's colour (Setup > Appearance) as mail programs can read it: white on it reads well. */
export const MAIL_ACCENTS = { indigo: "#5d34dc", blue: "#1447e6", teal: "#006b63", violet: "#7008e7", rose: "#c70036" } as const;
export type MailAccent = keyof typeof MAIL_ACCENTS;

export type MailColours = { main: string; mark: string };

export const HEX_COLOUR = /^#[0-9a-f]{6}$/i;

const channels = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));

function luminance(hex: string) {
  const [r, g, b] = channels(hex).map((c) => (c / 255 <= 0.04045 ? c / 255 / 12.92 : ((c / 255 + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/** How well one colour is told from the other, 1 to 21 (WCAG). */
export function contrast(a: string, b: string) {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

/** What is wrong with the colours picked, by field; empty when nothing is. */
export function mailColourErrors({ main, mark }: MailColours): Partial<Record<"mailMain" | "mailMark", string[]>> {
  const errors: Partial<Record<"mailMain" | "mailMark", string[]>> = {};
  if (!HEX_COLOUR.test(main)) errors.mailMain = ["Pick a colour."];
  else if (contrast(main, "#ffffff") < 4.5) errors.mailMain = ["Too light: white words on it would be hard to read. Pick a darker colour."];
  if (!HEX_COLOUR.test(mark)) errors.mailMark = ["Pick a colour."];
  else if (contrast(mark, "#ffffff") < 3) errors.mailMark = ["Too light to be seen on white. Pick a darker colour."];
  return errors;
}

/** The colours in use: the ones picked, or the organisation's own. */
export const mailColours = (look: { main: string | null; mark: string | null }, accent: MailAccent): MailColours => {
  const own = MAIL_ACCENTS[accent];
  const main = look.main ?? own;
  return { main, mark: look.mark ?? main };
};

/** Quieter words on the main colour: a tint of it, or white where a tint would not read well. */
export function softOn(main: string) {
  const tint = `#${channels(main).map((c) => Math.round(c + (255 - c) * 0.8).toString(16).padStart(2, "0")).join("")}`;
  return contrast(tint, main) >= 4.5 ? tint : "#ffffff";
}