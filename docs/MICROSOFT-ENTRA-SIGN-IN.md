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
6. Under **Token configuration**, choose **Add optional claim**, token type **ID**, tick **auth_time**, and choose **Add**. It tells the desk when the person last really signed in at Microsoft. **Confirm with Microsoft** in My account needs it (see below); signing in works without it. If mail and sign-in use two app registrations, this is the one for sign-in.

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
- **Confirm with Microsoft:** in **My account > Two-factor sign-in**, a linked person can sign in at Microsoft once more instead of typing a service desk password, before a phone app is set up.
  - The desk asks Microsoft for a new sign-in (`prompt=login`). That alone proves nothing, because it stands in an address the browser can change. So the desk accepts only a token whose signed `auth_time` is later than the moment the button was pressed (one minute is allowed for clocks). The token's issue time is never used instead.
  - The Microsoft user must be the linked one, and its user name must equal the account's email address. An account linked to a Microsoft user with another name uses the service desk password.
  - It signs nobody in and links nothing. It ends in `two_factor.microsoft_confirmed` in the audit log, or in `login.entra_failed` with `no_auth_time`, `not_fresh` or `other_account`.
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
   - **Update names, job titles, phones, employee IDs, office, address and departments:** a department is set only when the desk already has one with that name, unless **Make departments…** below is on. The table under step 4 lists every detail.
   - **Fill in Reports to from the manager in Microsoft:** off at first. Reports to decides who approves a request and where an escalation goes, so look at the preview first (step 4).
   - **Make departments the desk does not have yet:** off at first. They are made without a site.
   - **Give a requester without a site the site named like their office:** off at first. The office in Microsoft must be the site's exact name. A technician's site is never changed, because it decides which requests they see.
   - **Turn off linked accounts…:** a linked account whose Entra user is disabled is turned off at once, and its sessions end. One whose Entra user is deleted or out of the group is turned off only when two runs in a row miss it, because Microsoft's group index can lag behind recent changes.
   - **Sync every night:** runs at 02:45 UTC.

   Press **Sync now** to run it at once. The page shows the outcome of the last run, or Microsoft's reason when it was refused. **What the last sync filled in, and what it left out** gives the numbers per detail and the reasons.

   A refused run ("Insufficient privileges", for example just before admin consent was granted) drops the app token the desk kept, and so does saving the sign-in settings. The next run asks Entra for a new token, so permissions granted since count at once instead of after the old token expires.
4. **Preview the next sync** shows what a sync would do now, and changes nothing: how many people would be added, how many would get a manager, a phone or a department, who is left out and why, and which technicians would have nobody above them for escalations. It counts the three switches above as if they were on, and says which are off. While **Add Entra users who have no desk account** is off, those people are not counted; select **Show who would be added** to see their names and what they would get, before you switch it on.

### What is copied

| In Microsoft (Graph name) | In the desk |
| --- | --- |
| Display name, first name, last name (`displayName`, `givenName`, `surname`) | Full name, First name, Last name |
| Job title (`jobTitle`) | Job title |
| Business phone (`businessPhones`; Microsoft keeps one per person) | Phone |
| Mobile phone (`mobilePhone`) | Mobile |
| Employee ID (`employeeId`) | Employee ID |
| Department (`department`) | Department, by name |
| Manager (`manager`) | Reports to, with its own switch |
| Office location (`officeLocation`) | Office, as text; and an empty Site, with its own switch |
| Company, street, city, state, postal code, country | the same fields under Office and address |
| Mail (`mail`), when it is not the address the desk has | Other mail address, to read only |

**Which value wins:**
- When both have a value, Microsoft's wins, the manager included. Change it there, or it comes back at the next sync.
- An empty value in Microsoft never wipes one typed in the desk.
- The site is the exception: it is filled in only when it is empty.
- The email address of the account, its customer and its roles are never changed.

**Managers** are filled in last, once everyone is added and linked, so a manager added in the same run counts too. They are matched by their Entra user, never by name. A manager is left out, and Reports to stays as it was, when they:
- are turned off in Microsoft;
- are not among the people synced (outside the group), or have no linked desk account;
- have a desk account that is turned off;
- are the person themself, or would make the reporting lines go round in a circle, together with lines set by hand.

The app needs no new permission for this: User.Read.All, which the sync has already, covers it.

### A detail that stays empty

The desk shows how many people have each detail in Microsoft. When that number is low, the detail is missing in Microsoft itself:

1. Open one person in the Microsoft Entra admin center (Users > the person > Properties). Empty there: the sync has nothing to copy.
2. When your people come from your own Active Directory, open the same person in Active Directory Users and Computers:
   - Telephone number is on the General tab, Mobile on the Telephones tab, and Job Title, Department, Company and Manager on the Organization tab;
   - the employee ID has no field of its own: turn on View > Advanced Features, then open Attribute Editor > `employeeID`.
3. Empty there too: nobody has filled it in yet. Fill it in, and it follows by itself: Entra Connect copies changes every 30 minutes, and the desk picks them up at the next sync.
4. Filled there but empty in Microsoft: Entra Connect is not copying it. On the server that runs Microsoft Entra Connect, open it and choose Configure > Customize synchronization options, and go to Optional features. With **Azure AD app and attribute filtering** (Microsoft Entra app and attribute filtering) ticked, check on the page after it that the attribute is not left out: `telephoneNumber`, `mobile`, `title`, `department`, `physicalDeliveryOfficeName`, `company`, `manager`, `employeeID`. A manager also needs both people to be synced.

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
- **Audit entries:** `login.entra`, `user.entra_linked`, `user.entra_created`, `user.entra_manager` (a sync changed Reports to), `login.entra_refused`, `login.entra_failed`, `login.password_refused`, `user.entra_link_started`, `user.entra_link_refused` and `two_factor.microsoft_confirmed`.

## Sources

- ID token claims (oid, tid, idp, preferred_username, email): https://learn.microsoft.com/entra/identity-platform/id-token-claims-reference
- Validating tokens and the signing keys (`discovery/v2.0/keys`, `appid`): https://learn.microsoft.com/entra/identity-platform/access-tokens#validate-tokens
- Not using the email claim for authorization: https://learn.microsoft.com/graph/applications-authenticationbehaviors#prevent-the-issuance-of-email-claims-with-unverified-domain-owners
- Optional claims, including `xms_edov` and `auth_time`: https://learn.microsoft.com/entra/identity-platform/optional-claims-reference and how to add one: https://learn.microsoft.com/entra/identity-platform/optional-claims
- List users (User.Read.All, `$select`, pages of up to 999): https://learn.microsoft.com/graph/api/user-list?view=graph-rest-1.0
- List group transitive members (GroupMember.Read.All, `ConsistencyLevel: eventual`): https://learn.microsoft.com/graph/api/group-list-transitivemembers?view=graph-rest-1.0
- Paging with `@odata.nextLink`: https://learn.microsoft.com/graph/paging
- A user's manager with `$expand`: https://learn.microsoft.com/graph/api/user-list-manager?view=graph-rest-1.0 and https://learn.microsoft.com/graph/query-parameters. That page does not list application permissions for one user's manager; the list of users with `$expand=manager` works with User.Read.All (tried on 26 December 2026).
- `$expand` does not go with the advanced queries a group's members need: https://learn.microsoft.com/graph/aad-advanced-queries
- What Entra Connect copies from Active Directory: https://learn.microsoft.com/entra/identity/hybrid/connect/reference-connect-sync-attributes-synchronized
- Leaving attributes out in Entra Connect: https://learn.microsoft.com/entra/identity/hybrid/connect/how-to-connect-install-custom
