# TECH-09 Resolve and close a request

**Purpose:** Record what fixed the problem and finish the request, so the requester can confirm the fix and the desk keeps the answer for next time.

**Who:** The technician working on the request.

#### Before you start

- The work is done and you have checked that it works.
- Complete or cancel every open task on the **Tasks** tab (see [TECH-06](tech-06-add-tasks.md)). A request with open tasks cannot be resolved.
- Log your time if you have not yet (see [TECH-05](tech-05-log-work-time.md)), or use **Add worklog** in step 4.

#### Steps

**1.** Open the **Details** tab of the request and find the **Resolution** card.

**2.** Describe the fix in **Resolution**, in words the requester understands. To use a standard text, pick one in **Insert resolution template**.

**3.** In **Request status**, choose **Resolved**. The requester can then confirm the fix or reopen the request (see [REQ-07](req-07-confirm-or-reopen.md)). Choose **Closed** only when the requester has already confirmed the fix. Leave **Open (as now)** to save the resolution without changing the status.

**4.** Choose a **Closure code**, for example **Fixed** or **Workaround provided**, and add **Closure comments** if useful. Tick **Add worklog** to log your time in the same step.

![The Resolution card filled in, with Request status Resolved](images/tech-09-resolution-form.png)

**5.** Select **Apply**. Or, if the fix is worth sharing, select **Save and add to solutions**: the request is resolved and a new solution opens, filled from your resolution (see [TECH-10](tech-10-solution-from-a-request.md)).

The clip shows a technician resolving a request and saving the fix as a draft solution.

![Clip: resolving a request and starting a solution](videos/tech-resolve-with-solution.png)

▶ [Watch the clip: resolving a request and starting a solution (17 seconds)](videos/tech-resolve-with-solution.webm)

To close a request straight away, for example one the requester has already confirmed, select **Close** at the top of the request, choose a **Closure code**, add **Closure comments** and select **Close request**.

![The Close dialog](images/tech-09-close-dialog.png)

#### What you see when it worked

**Status** in **Properties** reads **Resolved** (or **Closed**), and a **Resolved** date appears under the SLA dates. The requester gets an e-mail and sees the resolution on their portal page with a **Yes, it is fixed** button.

![The resolved request](images/tech-09-resolved.png)

#### If something goes wrong

- **This request cannot be completed yet. Complete or cancel the open tasks first:** open the **Tasks** tab, complete or cancel the open tasks, then apply again.
- **The desk asks for a closure code or a category:** your desk requires them before a request is closed. Fill them in and apply again.
- **The requester reopens the request:** read their reason in **Conversations**, set the status to **In Progress** and carry on (see [TECH-04](tech-04-status-and-priority.md)).

#### Related SOPs

- [TECH-10 Create a solution from a request](tech-10-solution-from-a-request.md)
- [REQ-07 Confirm a fix or reopen a request](req-07-confirm-or-reopen.md)
- [TECH-06 Add tasks](tech-06-add-tasks.md)
