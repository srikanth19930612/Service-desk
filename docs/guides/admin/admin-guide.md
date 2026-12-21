# SVNT Service Desk: Admin guide

This guide is for the people who set up and look after the desk: administrators who work in **Setup**. It walks through the settings in the order you usually need them, from the organization and its people to requests, mail, security, data and monitoring. Each section says where the page is, what it does and what to watch out for.

The pictures and clips were taken on a desk loaded with sample data, so the names you see (Asha Thomas, Priya Nair, Head Office and so on) are fictional. Your own desk shows your own people and records.

> **Note:** Most Setup pages need the **Administrator** role. A **Site Administrator** sees only the parts of Setup their role allows.

---

## 1. Getting around Setup

### Opening Setup

Select the gear button in the top bar, next to the bell (its tooltip says **Setup**), or go straight to the address of your desk followed by `/admin`. Only people with Setup rights see the gear. The Setup home shows every group of settings as a card: **Organization**, **Users & permissions**, **Mail settings**, **Layouts**, **Helpdesk**, **Problems, changes & releases**, **Assets & CMDB**, **Templates**, **Self-service portal**, **Automation** and **Data**.

![The Setup home, with a card for each group of settings](images/setup-home.png)

### Finding a setting

Type a word into **Search in Setup** at the top of the Setup home. The cards shrink to the pages whose names match, so you can pick one without knowing which group it is in. The start of a word is enough (`serv lev`), and so are a name's initials (`sla` finds **Service level agreements**).

![Searching the Setup home for mail](images/setup-home-search.png)

Every Setup page has the same frame: the Setup tree on the left, the path to the page (for example **Setup / Helpdesk / Categories**) at the top, and the other pages of the same group as tabs under it. The search box is in the top bar of every Setup page too; it lists matching pages with their group.

![A Setup page: the tree on the left, the path and the group's tabs on top](images/setup-frame.png)

![Search in Setup on a Setup page, listing matching pages](images/setup-bar-search.png)

The clip shows how to find the service level agreements by searching.

![Clip: finding a page in Setup](videos/setup-search.png)

▶ [Watch the clip: finding a page in Setup (10 seconds)](videos/setup-search.webm)

> **Tip:** Each card on a Setup page has its own **Save** button, which saves only that card.

---

## 2. Your organization

The **Organization** group holds the settings that describe your company: its name, its sites and departments, when it works and how the desk looks.

### Instance settings

**Setup > Organization > Instance settings** holds the desk's name (shown in the top bar, on the sign-in page, in page titles and at the foot of every mail), a description, a logo, the day weeks start on and the date and time format. The box at the bottom shows the desk's time zone, which comes from the server configuration, and its currency, with a link to the exchange rates.

![Instance settings](images/instance-settings.png)

### Sites and departments

A site is a location with its own time zone, working hours and holidays. **Setup > Organization > Sites** lists them; select **New site** to add one, or a site's name to change it.

![The list of sites](images/sites.png)

Departments belong to a site. **Setup > Organization > Departments** lists them with their site and head.

![The list of departments](images/departments.png)

### Operational hours and holidays

Operational hours decide when SLA clocks run. **Setup > Organization > Operational hours** holds one or more schedules. Open a schedule to set the hours for each day of the week, tick **Round the clock (24 x 7)** for a desk that never closes, or tick **Default for sites without their own schedule**. Under **Special operational hours** you can give a date different hours or close it for the day.

![A schedule of operational hours, with its weekly hours and special dates](images/operational-hours-edit.png)

**Setup > Organization > Holiday groups** holds the public holidays. A site follows one holiday group; SLA clocks stop on those days unless an SLA says otherwise.

### Appearance and navigation

**Setup > Organization > Appearance and navigation** sets the look everyone starts with (theme, accent colour, text size, a sidebar or top menu) and the order of the tabs. Untick **Let people choose their own look and tabs** to keep everyone on your choice.

![Appearance and navigation](images/appearance.png)

---

## 3. People

The **Users & permissions** group holds everyone who uses the desk. **Technicians** work on requests; **requesters** raise them. A role decides what a technician may do, and technician groups decide which requests they look after.

### Technicians and requesters

**Setup > Users & permissions > Technicians** lists the technicians. Type part of a name or email address into the search box and select **Search** to narrow the list. The **Status** column shows whether each person is **Active**, **Invited**, has **No login** or is **Inactive**.

![The technician list, searched for sample addresses](images/technicians-list.png)

**Setup > Users & permissions > Requesters** works the same way. A requester's page also holds their job title, department and manager (**Reports to**, used for manager approvals).

![The requester list](images/requesters-list.png)

To add several people at once, select **Import from CSV** on either list. To turn an existing requester into a technician, select **Add from existing people** on the technician list.

### Adding a technician

1. Go to **Setup > Users & permissions > Technicians** and select **New technician**.
2. Fill in **Full name** and **Email**, and if you like the job title, phone, **Site** and **Department**.
3. Under **Roles**, tick what the person may do. **Technician** is ticked already.
4. Under **Technician groups**, tick the groups whose requests they work on.
5. Leave **Email an invitation to set a password** ticked to send the person a link to choose their password, or untick it to set up their sign-in later.
6. Select **Save**.

![A new technician filled in: name, email, site and department](images/technician-new-top.png)

![Roles and technician groups on the new technician form](images/technician-new-roles.png)

![Clip: adding a technician](videos/add-technician.png)

▶ [Watch the clip: adding a technician (25 seconds)](videos/add-technician.webm)

> **Important:** People cannot be deleted, because their requests and history stay on record. To stop someone signing in, open their page and untick **Active** or **Can sign in**. To erase their personal details on request, see Privacy settings below.

### Roles and permissions

**Setup > Users & permissions > Roles** lists the roles and how many permissions each grants. The built-in roles are **Administrator**, **Site Administrator**, **Technician**, **Requester** and **Change requester**.

![The list of roles](images/roles-list.png)

A role is a grid: one row per module (requests, problems, changes, assets and so on) and one column per action (view, create, edit, delete, assign, close, approve, manage). For each cell you pick a scope:

| Scope | The action applies to |
| --- | --- |
| **Own** | Records they raised or that are assigned to them |
| **Group** | Records of their technician groups; for requests, also new requests that no one has routed yet (no group and no technician), so they can be picked up. Deleting stays within their groups. |
| **Site** | Records of their sites |
| **All** | Every record |

Built-in roles are read-only. To make your own, copy a built-in role's settings into a new role and change what you need.

![The Technician role's permission grid](images/role-technician.png)

### Technician groups

Technician groups (often called support groups) gather the technicians who handle one kind of work, such as **Hardware** or **Network**. A category or a template can send new requests to a group, and auto-assign can then pick a technician from it.

![The list of technician groups](images/technician-groups.png)

Open a group to change its name, group email, site and **Members**. Under **Technicians to notify** you choose who hears when a request lands in the group, sits unpicked or is updated.

![A technician group with its members](images/technician-group-edit.png)

The clip creates a group and adds two members.

![Clip: creating a technician group](videos/technician-group.png)

▶ [Watch the clip: creating a technician group (30 seconds)](videos/technician-group.webm)

### User groups

**Setup > Users & permissions > User groups** gathers requesters, for example to choose who may see a template in the portal or who an announcement is for. The sample data has none yet; select **New user group** to make one.

---

## 4. Requests

The **Helpdesk**, **Templates** and **Automation** groups shape how requests are raised, sorted, timed and closed.

### Categories

**Setup > Helpdesk > Categories** holds three levels: category, sub category and item, such as **Hardware > Printer > Paper jam**. A category can send new requests to a **Default group** or a **Default technician**.

![The list of categories](images/categories.png)

Open a category to change it and to add sub categories and items at the bottom.

![The Hardware category with its sub categories and items](images/category-edit.png)

### Statuses and priorities

**Setup > Helpdesk > Statuses** lists the statuses a request can have, grouped by type: **In progress** or **Completed**. The **Stop SLA timer** column shows which statuses pause the SLA clock, as **On Hold** does.

![The list of statuses](images/statuses.png)

**Setup > Helpdesk > Priorities** lists the priorities, and **Setup > Helpdesk > Priority matrix** works out a request's priority from its impact and urgency.

![The priority matrix: impact down the side, urgency across the top](images/priority-matrix.png)

### Request templates and the service catalog

A request template is a ready-made form for a common request. **Setup > Templates > Request templates** lists them with their kind, whether requesters see them, and how many requests use each. Each kind (incident or service request) has one default template.

![The list of request templates](images/templates-list.png)

Open a template to set its name, kind, default subject and where it appears in the portal's service catalog (**Service category**). Further down you can add **Questions for the requester**, approval stages, tasks created automatically, default field values and the form layout.

![The top of a request template](images/template-edit-top.png)

The **Service catalog** part of the template holds the catalog heading and cost, the questions, the approval stages, the tasks and who may use the template in the portal. Approval stages start when the request is submitted. Each stage can ask the requester's manager, a department head, people in an organization role or named people; hold Ctrl (or Cmd) to pick several. A stage with nobody to ask is skipped.

![The service catalog part of a template: questions, approval stages, tasks and who may use it](images/template-approvals.png)

To create a template:

1. Go to **Setup > Templates > Request templates** and select **New template**.
2. Enter a **Name**, choose the **Kind** and write a short **Description** (requesters see it in the portal).
3. Fill in **Default subject** if requests from this template should start with one.
4. Tick **Requesters can use it in the portal** and pick a **Service category** to show it in the catalog.
5. Add questions, approval stages and tasks if the request needs them.
6. Select **Save**.

In the clip the template is kept out of the portal while it is being tried out.

![Clip: creating a request template](videos/request-template.png)

▶ [Watch the clip: creating a request template (25 seconds)](videos/request-template.webm)

**Setup > Templates > Service categories** holds the headings of the catalog, such as **Hardware and equipment** or **Access and accounts**.

![Service categories](images/service-categories.png)

**Setup > Templates > Reply and resolution templates** holds ready-made text that technicians insert into replies and resolutions.

### Additional request fields

**Setup > Helpdesk > Additional request fields** adds your own fields to the request form, such as an asset tag or a cost code. Tick **Holds PII** on a field with personal information so it can be erased when someone asks to be forgotten.

### Request settings: closing, archiving and approvals

**Setup > Helpdesk > Request settings** holds the rules for numbering, reopening, closing and approving requests. Two cards are worth a look on day one.

**Closing requests** sets what a technician must fill in before resolving or closing, how long a resolved request waits before it closes by itself (**Close resolved requests automatically after**), and archiving: **Archive closed requests after (days, 0 = never)** moves old closed requests out of the working lists. Archived requests become read-only; they are found under Archived requests and can be restored. You can limit archiving to some statuses, and name templates whose requests are never archived.

![The Closing requests card, with automatic closing and archiving](images/request-settings-closing.png)

**Approvals** sets whether approvers must comment, when approvals approve themselves, reminders to approvers, and the status a request waits in.

![The Approvals card](images/request-settings-approvals.png)

> **Note:** More closing rules (fields that must be filled in, checklists that must be finished) are under **Setup > Automation > Closure rules**.

### Service level agreements

An SLA sets how quickly a request must be answered and resolved. **Setup > Automation > Service level agreements** has a tab for **Incidents** and one for **Service requests**. The first active SLA, by **Order**, whose conditions match a new request applies to it.

![The list of SLAs](images/slas-list.png)

An SLA has three parts:

- **Applies to requests matching**: the conditions, such as **Priority is Critical**. Click each value you want; click again to take it off.
- **Targets**: **Respond within** and **Resolve within**, in days, hours and minutes. The clock counts only operational hours unless you tick **Resolve irrespective of operational hours**.
- **Escalations**: who hears, and who takes over, when a target is near or missed.

![An SLA's conditions](images/sla-conditions.png)

![An SLA's targets](images/sla-targets.png)

![An escalation level, opened](images/sla-escalation.png)

To set up an SLA:

1. Go to **Setup > Automation > Service level agreements**, choose the tab and select **New SLA**.
2. Enter a **Name** and an **Order** (lower numbers are checked first).
3. Under **Applies to requests matching**, select **+ Add condition** and choose the field, the test and the values.
4. Fill in the **Targets**.
5. Open an escalation level, tick **Enabled** and choose who to notify.
6. Leave **Active** ticked and select **Save**.

In the clip the SLA is saved with **Active** unticked, so it does not apply to any request until it is ready.

![Clip: setting up an SLA](videos/set-up-sla.png)

▶ [Watch the clip: setting up an SLA (25 seconds)](videos/set-up-sla.webm)

### Auto-assignment

**Setup > Automation > Technician auto-assign** gives a new request that has a group but no technician to a member of that group. It is off until you tick **Turn on auto-assign**. Choose **Round robin (take turns)** or **Load balancing (fewest open requests)**, when it happens, whether to skip technicians on leave, and anyone who should never be picked.

![Technician auto-assign](images/auto-assign.png)

### Business rules

**Setup > Automation > Business rules** act on a request when it is created or changed: set fields, assign it, or send a notice when conditions match. The sample data has none; select **New rule** to add one.

---

## 5. Knowledge, the portal and announcements

### The self-service portal

**Setup > Self-service portal > Portal and survey settings** decides what requesters can do in the portal: the welcome text, whether they can close their resolved requests, cancel open ones or raise requests for other people, what the portal search looks in, and which tabs the portal shows. The same page sets when requesters get a satisfaction survey.

![Portal and survey settings](images/portal-settings.png)

### Announcements

**Setup > Self-service portal > Announcements** lists the notices shown on the portal home page, such as a planned outage, with who may see them (**Access level**), the dates they show between and how often they were viewed. Select **New announcement** to add one.

![Announcements](images/announcements.png)

### Knowledge (solutions)

**Setup > Self-service portal > Solution configuration** sets how solution articles are numbered, whether they are suggested to technicians and requesters, whether requesters may comment, and whether new and changed solutions need approval before they are published. **Review new solutions after** puts a review date on each new solution.

![Solution configuration](images/solution-settings.png)

---

## 6. Notifications and mail

### Notification rules

**Setup > Automation > Notification rules** lists every mail the desk can send, with a tab for each kind of record (requests, problems, changes and so on), who receives it and whether it is **On** or **Off**. The picture shows the first rows of the request tab. Open one to turn it on or off and change its subject and message. The placeholders on the right, such as `{{request.subject}}`, are filled in when the mail is sent.

![The list of notifications](images/notifications-list.png)

![The Request received notification](images/notification-edit.png)


### Mail server settings

**Setup > Mail settings > Mail server settings** holds the server the desk sends mail through (**Outgoing mail**) and the mailbox it reads new requests from (**Incoming mail**). Each can be an ordinary mail server or a Microsoft 365 mailbox. Fill in the server name, port, security, user name and password, select **Test connection** to check them, then save.

The picture shows the outgoing form filled in with an example server, `smtp.contoso.example`.

![The Outgoing mail form, filled in with an example server](images/mail-server-outgoing.png)

> **Important:** Use **Test connection** before you rely on mail. It signs in to both servers and reports back; it does not send or read any mail.

**Setup > Mail settings > Mail addresses** lists the addresses that reach the desk. Every address must deliver to the support mailbox; mail from these addresses never becomes a request.

---

## 7. Sign-in and security

### Passwords

There is no separate password policy page. A new person gets a link to choose their own password (**Email an invitation to set a password** on their page). If someone forgets it, they select **Forgot password?** on the sign-in page, or you open their page under Technicians or Requesters and select **Send password reset** (**Resend invite** for someone who never set one).

### Two-factor sign-in

**Setup > Users & permissions > Two-factor sign-in** asks for a six-digit code from an authenticator app after the password. Under **Who must use two-factor sign-in** choose **Nobody**, **People with Setup rights**, **All technicians** or **Everyone, requesters too**. People who are not required can still turn it on for themselves in **My account**.

![Two-factor sign-in](images/two-factor.png)

> **Tip:** Turn it on for **People with Setup rights** first. Someone who loses their phone and recovery codes can have two-factor reset from their page under Technicians or Requesters.

### Sign in with Microsoft

**Setup > Users & permissions > Sign in with Microsoft** lets people sign in with their Microsoft 365 work account. You need an app registration in Microsoft Entra ID: register the redirect address the page shows, then enter the **Directory (tenant) ID**, **Application (client) ID** and **Client secret**, and tick **Offer "Sign in with Microsoft" on the sign-in page**. You can also stop everyone but administrators from using a password, and sync people from Entra.

![Sign in with Microsoft, turned off](images/microsoft-sign-in.png)

> **Important:** Administrators always keep their password, so Setup stays reachable if Microsoft does not.

### Privacy settings

**Setup > Users & permissions > Privacy settings** turns on the option to anonymize a person who leaves and asks to be forgotten. Anonymizing replaces their name and address, clears their contact details, and erases the fields marked as holding PII. It cannot be undone.

![Privacy settings](images/privacy-settings.png)

---

## 8. Assets and CMDB setup

The **Assets & CMDB** group holds the lists behind the asset and configuration database.

- **Asset settings**: the tag prefix new assets get, the default loan length, and whether people must confirm they received an asset assigned to them.
- **Product types** and **Products**: what kinds of things you own, such as laptops or monitors, and the models.
- **Asset states**: the life of an asset, such as In use, In store or Disposed.
- **CI types** and **Relationship types**: what the configuration database holds (as a tree of types) and how items depend on each other.

Each list has a **New** button at the top, such as **New product** or **New CI type**, and each entry opens to be changed or switched off.

The asset settings page:

![Asset settings: tag prefix, loan length and acknowledgements](images/asset-settings.png)

The products list, with each product's type and manufacturer:

![Products](images/products.png)

The CI types, each with its parent type:

![CI types](images/ci-types.png)

---

## 9. Data

### Importing data

**Setup > Data > Import data** loads sites, departments, technician groups, categories, vendors, requests, projects, users and assets from a CSV file. Pick what to import from the tabs, select **Download a sample file** to see the columns, fill it in, then select **Check file** before **Import**. Nothing is written until every row is fine. Records are matched by name: an existing record changes only in the cells you filled in. **Setup > Data > Import history** lists past imports and what each changed.

![Import data](images/import-data.png)

### Exporting data

**Setup > Data > Export data** downloads the records of one or more modules (requests, problems, assets and so on) as CSV or XLSX, at most 3,000 rows per module, newest first. Tick the modules, choose the dates and the format, and select **Export**. The finished file appears in the list below the form, ready to download.

![Export data](images/export-data.png)

### Archiving

Archiving lives in **Setup > Helpdesk > Request settings**, under **Closing requests** (see section 4). Archived requests leave the everyday lists but can still be found.

### Sample data

A new desk can be loaded with sample people and records to try things out. When sample data is loaded, the Setup home shows a **Remove sample data** button at the top right. It removes every sample record, person and asset in one go and cannot be undone, so press it only when you are ready to start with your own data.

### Backups

**Setup > Data > Backups** decides when the database and attachments are backed up, how long backups are kept and where they go. The card at the top shows whether the server's backup timer is running; until its owner installs it on the server, no backup asked for here runs.

To back up on a schedule:

1. Tick **Back up on a schedule**.
2. Choose **Every day**, or **On these days** and tick the days.
3. Set the time in **At** (24-hour clock; a quiet hour is best) and **Keep backups for (days)**.
4. Leave **Folder on the server** empty for the installation's own backups folder.
5. Select **Save**.

![A schedule filled in: every day at 02:15](images/backups-schedule.png)

![Clip: scheduling backups](videos/schedule-backups.png)

▶ [Watch the clip: scheduling backups (15 seconds)](videos/schedule-backups.webm)

**Back up now** asks for one backup straight away; the server starts it within five minutes. The list **Backups asked for** shows each one and how it went.

> **Important:** Copy backups off the server too. A backup on the same disk does not survive the loss of that disk.

---

## 10. Monitoring

### System status

**Setup > Data > System status** checks the desk's health. The **Checks** table watches the background worker, outgoing mail, the incoming mailbox, the user sync from Microsoft Entra ID, backups and their copy off the server, the attachment storage disk, unexpected errors, the site certificate and the dates you write down. Each check is **Working**, **Problem** or **Not watched**, with a detail line saying what is wrong and since when. Further down the page are the scheduled jobs, the version and the recent backups. Problems are also announced to the administrators in the bell and by mail.

- **Alert channel** posts the same problems to a Teams channel. In Teams, open the channel's **Workflows**, choose **Send webhook alerts to a channel**, and paste the address here. **Send a test** shows whether it arrives.
- **Dates to watch** warns 21 days before something ends that the desk cannot see, such as a client secret made in Microsoft Entra ID. Write one a line: `2027-06-30 Microsoft sign-in secret`.
- **Errors in the desk** lists what nobody expected to go wrong, with the reference the error page showed.

![System status checks](images/system-status-checks.png)

### Audit log

**Setup > Data > Audit log** records who changed what in Setup and on records, and every sign-in. Filter by text, record type and time. Each entry is in plain words ("Contract created"); point at it to see its code, which the CSV export uses.

![The audit log, filtered to one person](images/audit-log.png)

### System log

**Setup > Data > System log** records what the desk did in the background, such as sending mail, fetching mail or running backups, and any errors. Filter by type, module and time.

![The system log, filtered to backups](images/system-log.png)

---

## 11. First-day checklist

Work through this list when you set up a new desk.

1. **Instance settings**: set the desk's name and logo.
2. **Sites**, **Departments**, **Operational hours** and **Holiday groups**: describe your organization.
3. **Mail server settings**: set up outgoing and incoming mail and select **Test connection**.
4. **Technician groups**: create a group for each team.
5. **Technicians**: add your technicians, with their roles and groups.
6. **Requesters**: import your people from a CSV file, or turn on **Sign in with Microsoft**.
7. **Categories**: set up categories and give each a default group.
8. **Request templates** and **Service categories**: build the catalog requesters see.
9. **Service level agreements**: set response and resolution targets.
10. **Technician auto-assign**: decide whether new requests pick a technician by themselves.
11. **Two-factor sign-in**: require it for **People with Setup rights** at least.
12. **Backups**: schedule backups and check **System status**.
13. When you are ready to go live, remove the sample data from the Setup home.
