# Sign in with Microsoft (Microsoft Entra ID)

People can sign in to the desk with their Microsoft 365 work account (Setup > Users &
permissions > Sign in with Microsoft). Microsoft checks the password and any multi-factor or
Conditional Access rules. The desk receives a signed ID token, checks it, and opens its own
session. One organisation (tenant) only.

You need an Entra administrator (Application Administrator or higher) for step 1, and a desk
administrator with Setup rights for step 3.

## 1. Register the app in Entra

1. Open the Microsoft Entra admin center, go to App registrations, and choose New registration.
2. Fill in:
   - **Name:** for example "Service Desk sign-in".
   - **Supported account types:** "Accounts in this organizational directory only".
   - **Redirect URI:** platform **Web**. For the value, copy the address shown on the desk's Setup page, for example `https://desk.example.com/auth/entra/callback`.

   The address is built from `APP_URL` in the server configuration, so set `APP_URL` to the real https address first. In development `APP_URL` may name another port than the one the dev server uses; register what the page shows.
3. On the Overview page, note the **Application (client) ID** and the **Directory (tenant) ID**. Both are GUIDs.
4. Under Certificates & secrets, add a **client secret**. Copy its Value at once, because Entra shows it only once. Note its expiry date: on that day sign-in with Microsoft stops until a new secret is entered in Setup.
5. Under API permissions, the default **Microsoft Graph > User.Read** (delegated) is enough. The desk asks only for `openid profile`.

**Recommended:** under Enterprise applications > your app > Properties, set **Assignment required** to **Yes**. Then assign the users or groups who may use the desk. Microsoft then refuses everyone else before they reach the desk.

This can be the same app registration as Microsoft 365 mail (docs/MICROSOFT-365.md), or a separate one. A separate one keeps sign-in and mail rights apart.

## 2. Prepare the desk's accounts

- **Matching:** the desk matches an Entra user to a desk account once, on their first sign-in. It looks for an account whose email address equals the user's Entra **user name** (the UPN, such as `ana@contoso.com`). From then on the account is tied to that Entra user's object ID, which never changes, so renaming the user in Entra does not matter.
- **Who is matched by user name:** only some accounts, because a matching user name is the only proof. Anyone who can create or rename users in the tenant could otherwise become an unlinked desk account with that email, without its desk password or two-factor code.
  - Requesters: yes.
  - Technicians: only while "Password sign-in" is set to administrators only, because they could not sign in to link it themselves.
  - Accounts with Setup rights: never.
  - The others are refused with a message to link from My account.
- **Linking from My account:** in **My account > Sign in with Microsoft**, a person signed in with their password and two-factor code chooses **Link my Microsoft account**, signs in at Microsoft, and comes back linked.
  - Any account can link this way, whatever its Microsoft user name.
  - Only the account that started the link, still signed in in that browser, is linked.
  - A Microsoft user already linked to another desk account is refused.
- **Mail on every link:** the owner gets a mail whenever their account is linked, at sign-in or from My account. A sync mails only the technicians it links, since its first run links many requesters.
- **Email claim:** the email claim in the token is never used for this. Microsoft warns that it can be wrong and must not decide access.
- **Guests:** guests of the organisation (users from other tenants) are refused.
- **Accounts already linked:** an account already linked to one Entra user is never handed to another.
- **Accounts turned off:** they stay turned off.
- **New people:** with "Create a requester account…" on, someone of the organisation without a desk account gets a requester account on their first sign-in. Technicians and their rights are always made in Setup.

## 3. Turn it on in the desk

Setup > Users & permissions > Sign in with Microsoft:

- **Directory (tenant) ID** and **Application (client) ID:** from step 1.
- **Client secret:** from step 1. It is sealed with `SETTINGS_SECRET_KEY`, which must be set in the server configuration, and never shown again. Leaving the field empty keeps it, but only while the tenant and application stay the same.
- **Password sign-in:**
  - "Everyone may still use a password" (the default).
  - "Only administrators (Setup rights)". Administrators always keep their password, so Setup stays reachable if Microsoft or the app registration has a problem.
- Tick **Offer "Sign in with Microsoft"** and save. The sign-in page then shows the button.

## 4. Sync users from Entra (optional)

The same page can keep the desk's people in step with Entra. It uses the same app, with
**application** permissions (no user signs in):

1. In Entra, open the app, then API permissions > Add a permission > Microsoft Graph > **Application permissions**. Add **User.Read.All**. To sync only one group, also add **GroupMember.Read.All**.
2. Choose **Grant admin consent**.
3. In the desk, under "Sync users from Entra":
   - **Group (object ID):** sync only this group's members, nested groups included, or leave it empty to sync everyone in the organisation. A group named for the desk's users is a good fit; it keeps service accounts and rooms out.
   - **Add Entra users who have no desk account:** they become requesters, with the Requester role and no password, so they sign in with Microsoft. It is off at first: without a group, the first run would add every member of the organisation, service accounts included.
   - **Update names, job titles, phones, employee IDs and departments:** a department is set only when the desk already has one with that name.
   - **Turn off linked accounts…:** a linked account whose Entra user is disabled is turned off at once, and its sessions end. One whose Entra user is deleted or out of the group is turned off only when two runs in a row miss it, because Microsoft's group index can lag behind recent changes.
   - **Sync every night:** runs at 02:45 UTC.

   Press **Sync now** to run it at once. The page shows the outcome of the last run, or Microsoft's reason when it was refused.

   A refused run ("Insufficient privileges", for example just before admin consent was granted) drops the app token the desk kept, and so does saving the sign-in settings. The next run asks Entra for a new token, so permissions granted since count at once instead of after the old token expires.

Accounts are matched as at sign-in: by the Entra user once linked, otherwise by user name (UPN)
equal to the desk email, under the same rule for technicians and administrators. A desk account
linked to another Entra user, or one the rule does not link by user name, is left alone and listed.
Guests are never added.

Two safeguards protect against a wrong group:
- Accounts with Setup rights are never turned off by a sync.
- A run that would turn off more than a quarter of the linked accounts (at least 5) turns off none, and says so.

Email addresses are never changed, and nobody is turned back on by a sync.

## How it works

- **The flow:** the authorization code flow with the client secret and PKCE, with `state` and `nonce`. A short sealed cookie, valid 10 minutes, holds the sign-in's state, nonce and PKCE verifier. Only `/auth/entra` reads it, and only once.
- **Checking the ID token:**
  - It must be RS256 and signed by one of the tenant's published keys. Keys are fetched again once when an unknown key appears, and daily.
  - The issuer must be exactly `https://login.microsoftonline.com/<tenant>/v2.0`.
  - The audience must be the application, and the tenant must be the configured one.
  - It must not be expired, and the nonce must match the one sent.
- **Errors:** they return to the sign-in page with the desk's own short message. The full reason goes to the audit log (`login.entra_failed`), for example a wrong or expired secret (AADSTS7000215).
- **Signing out** ends the desk's session only, not the Microsoft one.
- **Audit entries:** `login.entra`, `user.entra_linked`, `user.entra_created`, `login.entra_refused`, `login.entra_failed`, `login.password_refused`, `user.entra_link_started` and `user.entra_link_refused`.

## Sources

- ID token claims (oid, tid, idp, preferred_username, email): https://learn.microsoft.com/entra/identity-platform/id-token-claims-reference
- Validating tokens and the signing keys (`discovery/v2.0/keys`, `appid`): https://learn.microsoft.com/entra/identity-platform/access-tokens#validate-tokens
- Not using the email claim for authorization: https://learn.microsoft.com/graph/applications-authenticationbehaviors#prevent-the-issuance-of-email-claims-with-unverified-domain-owners
- Optional claims, including `xms_edov`: https://learn.microsoft.com/entra/identity-platform/optional-claims-reference
- List users (User.Read.All, `$select`, pages of up to 999): https://learn.microsoft.com/graph/api/user-list?view=graph-rest-1.0
- List group transitive members (GroupMember.Read.All, `ConsistencyLevel: eventual`): https://learn.microsoft.com/graph/api/group-list-transitivemembers?view=graph-rest-1.0
- Paging with `@odata.nextLink`: https://learn.microsoft.com/graph/paging
