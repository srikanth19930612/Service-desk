# Two-factor sign-in

With two-factor sign-in, signing in with a password also asks for a six-digit code from an authenticator app on the person's phone. Someone who learns a password still cannot sign in without the phone.

It works with any app that follows the standard for time-based codes (RFC 6238), for example Microsoft Authenticator, Google Authenticator, Authy or a password manager that keeps codes.

## Before you start

The server must have `SETTINGS_SECRET_KEY` set (32 bytes, see DEPLOYMENT.md). The app's secret is sealed with it. Without it, nobody can set two-factor sign-in up and Setup refuses a rule.

Keep that key safe and unchanged. If it is lost or changed, codes from the app can no longer be checked. People can then sign in only with a recovery code, or after an administrator resets two-factor sign-in for them.

## For each person: My account

1. Open **My account** and go to **Two-factor sign-in**, then choose **Set up two-factor sign-in**.
2. In the authenticator app, add an account and scan the QR code. If scanning does not work, type the key shown under it.
3. Enter your current password (accounts that sign in only with Microsoft have none to enter) and the six-digit code the app shows, then choose **Turn on**.
4. Save the ten **recovery codes**: copy them, or save them as a file. Keep them away from the phone. Each one signs in once if the phone is lost. They are not shown again.

From then on, signing in with a password leads to a second page that asks for the code. You can type a recovery code there instead.

In My account you can also:

- make new recovery codes (the old ones stop working);
- turn two-factor sign-in off with a code, unless your organisation requires it for you.

The desk sends a mail when two-factor sign-in is turned on or off, and when a recovery code is used.

## For administrators: Setup > Two-factor sign-in

Under **Users & permissions > Two-factor sign-in**, choose who must use it:

| Choice | Who |
|---|---|
| Nobody | Each person may turn it on for themselves (the default) |
| People with Setup rights | Anyone whose role manages any part of Setup |
| All technicians | Every technician, and anyone with Setup rights |
| Everyone | Requesters too |

People the rule covers, who have not set it up, are asked to at their next password sign-in. The QR code appears right after the password, and they are signed in once the first code is accepted. Sessions already open are not ended by the rule.

Start with **People with Setup rights**. Set up your own app first, from My account, so your next sign-in does not surprise you.

### Someone lost their phone and their recovery codes

Open their page under **Technicians** or **Requesters** and choose **Reset two-factor sign-in**. Do this only once you are sure the request really comes from them.

The reset turns two-factor sign-in off, ends all their sessions and mails them. If a rule covers them, they set it up again at their next sign-in.

### The only administrator is locked out

If no other administrator can reset it, someone with access to the database server can turn two-factor sign-in off for one account. Replace the address with theirs:

```sql
UPDATE "User"
SET "totpSecret" = NULL, "totpEnabledAt" = NULL, "totpLastStep" = NULL, "recoveryCodes" = '{}'
WHERE email = 'admin@example.com';
```

Write down why it was done. The desk's audit trail does not record a change made in the database.

## Sign in with Microsoft

People who sign in with Microsoft are not asked for this code. Microsoft checks their password and any multi-factor sign-in under your organisation's rules (Conditional Access in Microsoft Entra ID). To require multi-factor sign-in for them, set it up in Entra.

## How it is kept safe

- Each code works once, and only for its 30-second window or the one either side.
- After five wrong codes for one account in 15 minutes, codes for that account are not checked until the window passes.
- The half-finished sign-in after the password lasts 10 minutes. It stops working if the password or the two-factor settings change.
- Recovery codes are kept only as hashes. Secrets are sealed with the server's key.
- Each step is in the audit trail: code_failed, enabled, disabled, reset, recovery_used and codes_replaced, all under two_factor.
