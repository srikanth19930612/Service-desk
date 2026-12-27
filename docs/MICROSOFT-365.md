# Microsoft 365 mail

The desk can send and read its mail through Microsoft 365 (Setup > Mail server settings, server
type "Microsoft 365"). It signs in as an app registered in Microsoft Entra, with a client secret;
no person signs in, and no redirect address is needed. Mail goes through Microsoft Graph:
sending uses the Mail.Send permission, reading uses Mail.ReadWrite (to mark mail read once it is
taken in). Microsoft 365 no longer accepts a plain password over IMAP, so this is the way to use
a Microsoft 365 mailbox.

You need an Entra administrator (to register the app) and an Exchange administrator (to limit it
to the support mailbox).

## 1. Register the app

1. In the Microsoft Entra admin center, open App registrations and choose New registration.
2. Name it, for example "Service Desk mail". Supported account types: this organisational
   directory only. Leave the redirect URI empty. Register.
3. On its Overview page, note the **Application (client) ID** and the **Directory (tenant) ID**.
4. Under Certificates & secrets, add a **client secret**. Copy its value straight away (it is
   shown once) and note when it expires: on that day mail stops until a new secret is entered in
   Setup. Put a reminder in a calendar.

## 2. Give it the support mailbox only

Granting Mail.Send or Mail.ReadWrite as application permissions in Entra lets the app send as, or
read, **every mailbox in the organisation**. Limit it to the support mailbox with Exchange
Online's RBAC for Applications, which Microsoft recommends over the older application access
policies. In Exchange Online PowerShell (`Connect-ExchangeOnline`):

```powershell
# The app's service principal in Exchange. Take both IDs from the app's page under Enterprise
# applications (Application ID and Object ID), not from App registrations, whose object ID differs.
New-ServicePrincipal -AppId <client-id> -ObjectId <enterprise-app-object-id> -DisplayName "Service Desk mail"

# A scope holding only the support mailbox.
New-ManagementScope -Name "Service Desk mailbox" -RecipientRestrictionFilter "PrimarySmtpAddress -eq 'helpdesk@contoso.com'"

# Send as it, and read it, within that scope only.
New-ManagementRoleAssignment -App <client-id> -Role "Application Mail.Send" -CustomResourceScope "Service Desk mailbox"
New-ManagementRoleAssignment -App <client-id> -Role "Application Mail.ReadWrite" -CustomResourceScope "Service Desk mailbox"

# Check: the support mailbox is in scope; any other mailbox is not.
Test-ServicePrincipalAuthorization -Identity <client-id> -Resource helpdesk@contoso.com
```

Microsoft's guide to these commands: https://learn.microsoft.com/en-us/exchange/permissions-exo/application-rbac

Do **not** also add Mail.Send or Mail.ReadWrite under the app's API permissions in Entra: an
unscoped grant there adds to the scoped one, and the app could reach every mailbox again. Changes
can take a little while to apply. The desk needs no restart for them: when Microsoft refuses it, it
signs in again at the next try (reading: within a minute), and **Test connection** always signs in
afresh.

For a quick trial in a test tenant only, the Entra way works too: API permissions, Add a
permission, Microsoft Graph, **Application** permissions, Mail.Send and Mail.ReadWrite, then
Grant admin consent. Remove it again before going live.

## 3. Enter it in the desk

Setup > Mail server settings, for Outgoing mail and Incoming mail each:

- Server type: **Microsoft 365**
- Directory (tenant) ID: from step 1 (or the tenant's domain, such as contoso.onmicrosoft.com)
- Application (client) ID: from step 1
- Client secret: from step 1
- Mailbox: the support mailbox, such as helpdesk@contoso.com
- Folder (incoming): Inbox, or a folder's name at the top of the mailbox or inside the Inbox

Press **Test connection** before Save. Sending is signed in only (nothing is sent): if the token
names Mail.Send the page says so; with RBAC for Applications it does not, and the permission is
checked when the first mail goes. Reading opens the folder and counts the unread mail.
Microsoft's own reason is shown when it refuses (for example AADSTS7000215 for a wrong or
expired secret).

The server needs SETTINGS_SECRET_KEY in its configuration to keep the secret. The secret is
sealed with it and never shown again. Leaving the field empty keeps it, but only while the
tenant, application and mailbox stay the same.

## Limits

- One mail carries up to 18 MB of files. With more than about 2 MB it is too large for one request
  to Microsoft Graph (4 MB, and the mail travels base64-encoded): the desk then makes a draft in
  the mailbox, adds each file to it and sends it. This needs **Mail.ReadWrite** for sending too,
  and the server must reach `outlook.office.com` as well as `graph.microsoft.com`.
- When Microsoft 365 does not take the files (no Mail.ReadWrite, or a size limit of the
  organisation), the mail goes out without the large ones and names them, and the System log says
  why.
- The global Microsoft cloud only; national clouds (US Government, China) are not offered.
- Microsoft may give a sent mail its own Message-ID. Replies still find their request by the
  reference in the subject, such as [INC-42].
- Mail is read every minute. When Microsoft asks the desk to slow down, the rest waits for the
  next run.
