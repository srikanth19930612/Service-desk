// Phase 422: what a kept login is for. Pure.

export const CREDENTIAL_KINDS = {
  server: "Server",
  firewall: "Firewall",
  switch: "Switch",
  router: "Router",
  wifi: "Wi-Fi",
  storage: "Storage",
  camera: "Camera or recorder",
  ups: "UPS",
  printer: "Printer",
  application: "Application",
  database: "Database",
  cloud: "Cloud or web account",
  remote: "Remote access",
  other: "Other",
} as const;
export type CredentialKind = keyof typeof CREDENTIAL_KINDS;
export const isCredentialKind = (v: string): v is CredentialKind => Object.hasOwn(CREDENTIAL_KINDS, v);
export const kindLabel = (kind: string) => (isCredentialKind(kind) ? CREDENTIAL_KINDS[kind] : CREDENTIAL_KINDS.other);

const ALIASES: Record<string, CredentialKind> = {
  "wi-fi": "wifi", wifi: "wifi", "access point": "wifi", ap: "wifi", wlc: "wifi",
  nvr: "camera", dvr: "camera", cctv: "camera", camera: "camera", recorder: "camera",
  fw: "firewall", utm: "firewall", modem: "router", gateway: "router",
  nas: "storage", san: "storage",
  app: "application", software: "application", web: "cloud", website: "cloud", portal: "cloud", saas: "cloud",
  db: "database", sql: "database",
  vpn: "remote", rdp: "remote", ssh: "remote", anydesk: "remote", teamviewer: "remote",
  "l2 switch": "switch", "l3 switch": "switch", "core switch": "switch",
  ilo: "server", idrac: "server", esxi: "server", hypervisor: "server", vm: "server",
};

/** The kind someone wrote in a file ("Firewall", "NVR", "wi-fi"), or null when it is none we know. */
export function kindFromText(text: string | null | undefined): CredentialKind | null {
  const t = (text ?? "").trim().toLowerCase();
  if (!t) return null;
  if (isCredentialKind(t)) return t;
  for (const [key, label] of Object.entries(CREDENTIAL_KINDS)) if (label.toLowerCase() === t) return key as CredentialKind;
  return ALIASES[t] ?? null;
}

/** How many earlier passwords of a login are kept beside the current one. */
export const KEPT_EARLIER_PASSWORDS = 5;
export const MAX_PASSWORD_LENGTH = 500;
export const MAX_NOTES_LENGTH = 4000;