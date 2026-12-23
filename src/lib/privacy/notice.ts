// Phase 418: the privacy notice. People read it and acknowledge it once per version; the rules
// here are pure, notice-data.ts reads and writes.

export type PrivacyNotice = {
  enabled: boolean;
  title: string;
  text: string;
  version: number;
  publishedAt: string | null;
  askTechnicians: boolean;
  askRequesters: boolean;
};

/** Whether there is a notice to show at all (the page, and the link on the sign-in page). */
export const noticeShown = (n: PrivacyNotice) => n.enabled && n.text.trim() !== "";

/** Whether people of this kind are asked to acknowledge it. */
export function noticeAsks(n: PrivacyNotice, userType: string): boolean {
  return noticeShown(n) && n.version > 0 && (userType === "TECHNICIAN" ? n.askTechnicians : n.askRequesters);
}

/** Whether this person still has to acknowledge the current version. */
export function noticeDue(n: PrivacyNotice, person: { userType: string; privacyAckVersion: number | null }): boolean {
  return noticeAsks(n, person.userType) && (person.privacyAckVersion ?? 0) < n.version;
}

export type NoticeInput = Pick<PrivacyNotice, "enabled" | "title" | "text" | "askTechnicians" | "askRequesters"> & { askAgain: boolean };

const same = (a: string, b: string) => a.replace(/\r\n/g, "\n").trim() === b.replace(/\r\n/g, "\n").trim();

/**
 * What a save stores. The version goes up, so everyone is asked again, when the words changed or
 * the administrator asks for it; a first text is version 1. Changing who is asked, the title or the
 * switch leaves earlier acknowledgements standing.
 */
export function nextNotice(was: PrivacyNotice, input: NoticeInput, now: Date): PrivacyNotice {
  const text = input.text.replace(/\r\n/g, "\n").trim();
  const raise = text !== "" && (was.version === 0 || !same(was.text, text) || input.askAgain);
  return {
    enabled: input.enabled,
    title: input.title.trim() || "Privacy notice",
    text,
    version: raise ? was.version + 1 : was.version,
    publishedAt: raise ? now.toISOString() : was.publishedAt,
    askTechnicians: input.askTechnicians,
    askRequesters: input.askRequesters,
  };
}

/** The notice's paragraphs: blank lines part them, single line breaks stay inside one. */
export function paragraphs(text: string): string[] {
  return text
    .replace(/\r\n/g, "\n")
    .split(/\n\s*\n/)
    .map((p) => p.trim())
    .filter(Boolean);
}