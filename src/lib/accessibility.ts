// Phase 359: each person's accessibility options (My account). One JSON value on their user row
// holds the whole group; the root layout turns the ones switched on into data attributes on <html>,
// and globals.css does the rest, as it does for the theme and the accent. Pure: no database here.
import * as z from "zod";

/** How long a message that closes by itself stays. The keys are the stored values. */
export const MESSAGE_DURATIONS = { standard: "Standard (about 6 seconds)", long: "Longer (about 20 seconds)", stay: "Until I close them" } as const;
export type MessageDuration = keyof typeof MESSAGE_DURATIONS;

export type Accessibility = {
  /** Links in text are always underlined. */
  underlineLinks: boolean;
  /** A thicker, two-tone focus outline on everything that takes focus. */
  strongFocus: boolean;
  /** Stronger text and border colours, in light and in dark. */
  moreContrast: boolean;
  /** No animations or transitions (the device's own setting is honoured either way). */
  reduceMotion: boolean;
  /** A band that follows the pointer and dims the rest of the page. */
  readingMask: boolean;
  /** How long self-closing messages stay. */
  messages: MessageDuration;
};

/** Everything off: what a person has until they choose, and what a broken stored value reads as. */
export const NO_ACCESSIBILITY: Accessibility = { underlineLinks: false, strongFocus: false, moreContrast: false, reduceMotion: false, readingMask: false, messages: "standard" };

/** The switches, in the order My account lists them. */
export const ACCESSIBILITY_SWITCHES = ["underlineLinks", "strongFocus", "moreContrast", "reduceMotion", "readingMask"] as const satisfies readonly (keyof Accessibility)[];

// A key that is missing, or holds something else than its own kind of value, reads as off.
const flag = z.boolean().catch(false);
const Stored = z.object({
  underlineLinks: flag,
  strongFocus: flag,
  moreContrast: flag,
  reduceMotion: flag,
  readingMask: flag,
  messages: z.enum(["standard", "long", "stay"]).catch("standard"),
});

/** The options a stored value stands for. Anything that is not an object of options reads as all off. */
export function parseAccessibility(stored: unknown): Accessibility {
  const parsed = Stored.safeParse(stored);
  return parsed.success ? parsed.data : NO_ACCESSIBILITY;
}

/** What to store: only what is switched on, and null when nothing is (the column's default). */
export function accessibilityToStore(a: Accessibility): Partial<Accessibility> | null {
  const on: Partial<Accessibility> = {};
  for (const key of ACCESSIBILITY_SWITCHES) if (a[key]) on[key] = true;
  if (a.messages !== "standard") on.messages = a.messages;
  return Object.keys(on).length ? on : null;
}

/**
 * The options a posted My account form asks for. A ticked box posts its name; an unticked one posts
 * nothing. `keep` is what the person has now: its message duration stays when the form has no such
 * field (it is offered to technicians only), or holds a value that is not on the list.
 */
export function accessibilityFromForm(form: FormData, keep: Accessibility, withMessages: boolean): Accessibility {
  const posted = form.get("messages");
  const messages = withMessages && typeof posted === "string" && posted in MESSAGE_DURATIONS ? (posted as MessageDuration) : keep.messages;
  return {
    underlineLinks: form.has("underlineLinks"),
    strongFocus: form.has("strongFocus"),
    moreContrast: form.has("moreContrast"),
    reduceMotion: form.has("reduceMotion"),
    readingMask: form.has("readingMask"),
    messages,
  };
}

/** The attributes <html> carries for the options switched on; an option that is off adds none. */
export function accessibilityAttributes(a: Accessibility) {
  return {
    "data-links": a.underlineLinks ? "underline" : undefined,
    "data-focus": a.strongFocus ? "strong" : undefined,
    "data-contrast": a.moreContrast ? "more" : undefined,
    "data-motion": a.reduceMotion ? "reduce" : undefined,
    "data-messages": a.messages === "standard" ? undefined : a.messages,
  } as const;
}
