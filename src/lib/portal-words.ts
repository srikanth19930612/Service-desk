// Phase 503: the words of the portal's home cards, the note after sending and the sign-in page, which
// an administrator may replace (Setup > Portal settings). A blank box means the standard words here.
export const PORTAL_WORDS = {
  signInText: "Sign in to continue",
  issueQuestion: "Something not working?",
  issueLabel: "Report an issue",
  serviceQuestion: "Need something new?",
  serviceLabel: "Service request",
  knowledgeQuestion: "Need quick answers?",
  knowledgeLabel: "Knowledge base",
  devicesQuestion: "Your laptop or phone?",
  devicesLabel: "My devices",
  thanksText: "Thanks, your request {number} has been received. We have emailed you a confirmation.",
} as const;

export type PortalWord = keyof typeof PORTAL_WORDS;
export type PortalWords = Record<PortalWord, string>;

/** The words to show: the administrator's where given, the standard ones otherwise. Pure. */
export function portalWords(own: Partial<PortalWords>): PortalWords {
  return Object.fromEntries((Object.keys(PORTAL_WORDS) as PortalWord[]).map((k) => [k, own[k]?.trim() || PORTAL_WORDS[k]])) as PortalWords;
}

/** The note after sending, with the request's number where {number} stands. Pure. */
export const thanksFor = (own: Partial<PortalWords>, number: string) => portalWords(own).thanksText.replaceAll("{number}", () => number);