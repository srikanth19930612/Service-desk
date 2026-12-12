# TECH-04 Change status and priority

**Purpose:** Keep a request's status and priority true to the facts, so the requester, your team and the SLA clock all see where it stands.

**Who:** The technician working on the request.

#### Before you start

- Open the request (see [TECH-01](tech-01-request-list-and-views.md)).
- Know which status fits:
  - **Open**: logged, nobody is working on it yet.
  - **In Progress**: you are working on it.
  - **On Hold**: you are waiting for something outside the desk, such as the requester, a part or a supplier. While a request is on hold its SLA clock usually stops.
  - **Resolved**: the fix is done; the requester can still confirm or reopen (see [TECH-09](tech-09-resolve-and-close.md)).
- Priority follows impact and urgency: how many people are affected and how soon it hurts.

#### Steps

**1.** In **Properties** on the right of the request, select the value next to **Status** and choose the new status, for example **In Progress**.

**2.** If the priority is wrong, select the value next to **Priority** and choose the right one, for example **High**.

**3.** As soon as you change a value, extra fields and an **Update** button appear under the properties. Type a short reason in **Comments** (or **Reason for a status change**, if your desk asks for one).

![Status and priority changed, with a reason, before Update](images/tech-04-properties-changed.png)

**4.** Select **Update**.

#### What you see when it worked

**Properties** shows the new status and priority. A change of priority can change the SLA, so **Due by** and **Resolution due** may move. The change and your reason are recorded on the **History** tab.

![The properties after the update: In Progress, High, new due dates](images/tech-04-properties-updated.png)

#### If something goes wrong

- **Update shows an error about the reason:** your desk asks for a reason for each status change. Fill in the reason field and select **Update** again.
- **The page says someone else changed the request:** another person saved a change after you opened the page. Reload the request, check their change and make yours again.
- **A status is not offered:** the request's life cycle does not allow that step from the current status. For example, use the **Details** tab to resolve a request (see [TECH-09](tech-09-resolve-and-close.md)).

#### Related SOPs

- [TECH-03 Reply to the requester or add a private note](tech-03-reply-or-note.md)
- [TECH-09 Resolve and close a request](tech-09-resolve-and-close.md)
- [TECH-11 Handle an SLA breach](tech-11-handle-an-sla-breach.md)
