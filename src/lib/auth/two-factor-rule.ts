// Phase 164: who must use two-factor sign-in (Setup > Two-factor sign-in). Pure, for tests.
export const TWO_FACTOR_RULES = {
  none: "Nobody (each person may turn it on in My account)",
  admins: "People with Setup rights",
  technicians: "All technicians",
  everyone: "Everyone, requesters too",
} as const;
export type TwoFactorRule = keyof typeof TWO_FACTOR_RULES;

/** Whether the rule asks this person for a code at sign-in, even if they never set it up. */
export function twoFactorRequired(rule: TwoFactorRule, person: { userType: string; admin: boolean }): boolean {
  switch (rule) {
    case "everyone":
      return true;
    case "technicians":
      return person.userType === "TECHNICIAN" || person.admin;
    case "admins":
      return person.admin;
    default:
      return false;
  }
}

/** What sign-in asks for after the password: nothing, a code, or setting the app up first. */
export type TwoFactorStage = "none" | "verify" | "enrol";

export function twoFactorStage(enabled: boolean, required: boolean): TwoFactorStage {
  if (enabled) return "verify";
  return required ? "enrol" : "none";
}
