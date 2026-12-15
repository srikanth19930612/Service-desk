// SEC-21: which desk accounts a Microsoft user may be linked to by user name alone (first sign-in
// or a sync), where the UPN equalling the desk email is the only proof. Someone who can create or
// rename users in the tenant could otherwise become any unlinked account with that email,
// skipping its desk password and two-factor code.
//
// - Accounts with Setup rights: never. They keep passwords, so they sign in with password and
//   code and link Microsoft from My account.
// - Other technicians: only while passwords are kept for administrators (they could not sign in
//   to link it themselves); otherwise as administrators.
// - Requesters: yes.
// Every link mails the account's owner (a sync mails technicians only: its first run links many).
import { hasSetupRights, type Grant } from "./setup-rights";

export type PasswordSignIn = "everyone" | "admins";

export function linksByUserName(account: { userType: "TECHNICIAN" | "REQUESTER"; admin: boolean }, passwordSignIn: PasswordSignIn) {
  if (account.admin) return false;
  return account.userType === "REQUESTER" || passwordSignIn === "admins";
}

/** The grants of a user loaded with roles → role → permissions. */
export const grantsOf = (u: { roles: { role: { permissions: Grant[] } }[] }) => u.roles.flatMap((r) => r.role.permissions);

export { hasSetupRights };

export const LINKED_MAIL = {
  subject: "Your account is linked to Microsoft",
  paragraphs: (how: string) => [
    `Your Service Desk account was linked to a Microsoft account ${how}. From now on, Sign in with Microsoft opens it.`,
    "If you did not do this, tell your administrator at once.",
  ],
};
