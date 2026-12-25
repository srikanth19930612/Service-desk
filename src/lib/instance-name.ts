// The desk's name in mails (Setup > Instance settings). Pure: the mail layouts and their tests use it
// without the settings.
export const DEFAULT_INSTANCE_NAME = "SVNT Service Desk";

const escapeHtml = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

/** The name in a mail, marked so the outbox can put in the current name when it sends. */
export const nameSpan = (name = DEFAULT_INSTANCE_NAME) => `<span data-instance-name>${escapeHtml(name)}</span>`;

/** A mail's HTML with the instance name brought up to date. */
export const withInstanceName = (html: string, name: string) =>
  html.replace(/<span data-instance-name>[^<]*<\/span>/g, () => nameSpan(name));

/** The logo's address; the stored file's name in it makes a new logo load at once. */
export const logoUrl = (logo: { storageKey: string }) => `/instance-logo?v=${encodeURIComponent(logo.storageKey.split("/").pop() ?? "")}`;
