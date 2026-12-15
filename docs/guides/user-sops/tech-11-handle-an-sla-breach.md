# TECH-11 Handle an SLA breach

**Purpose:** Spot requests that have passed their due time (an SLA breach), deal with them first and tell the requester what happens next.

**Who:** Technicians and team leads.

#### Before you start

- Every request gets due times from its SLA, based on its priority: **Response due** (the first answer) and **Resolution due** (the fix). **Due by** in **Properties** shows when the request must be resolved.
- When a due time passes, the request is overdue. Depending on your desk's settings, your lead may be told automatically.

#### Steps

**1.** Check for overdue requests at the start of each day and after lunch. In **Requests**, open the view menu and choose **My overdue requests**, or **Overdue** for all requests you can see. **My requests due today** and **Due today** show what will be overdue soon.

![The Overdue view, searched for one subject](images/tech-11-overdue-view.png)

**2.** Open an overdue request. An **Overdue** label shows next to the title, and the due date in **Properties** is in red.

![An overdue request](images/tech-11-overdue-request.png)

**3.** Act on it straight away:
- If nobody has it yet, pick it up (see [TECH-02](tech-02-pick-up-or-assign.md)).
- If you cannot finish it now, reply to the requester with what you are doing and when they can expect a fix (see [TECH-03](tech-03-reply-or-note.md)).
- If you are waiting for the requester or a supplier, set the status to **On Hold** with a reason (see [TECH-04](tech-04-status-and-priority.md)), so the SLA clock stops while you wait.
- If someone else must help, assign it or add a task, and tell your lead.

**4.** Add a note that explains why the request went over time, for example "waited two days for the replacement part". This helps your lead review breaches.

**5.** Resolve the request as soon as the fix is done (see [TECH-09](tech-09-resolve-and-close.md)).

#### What you see when it worked

The requester knows what happens next, and the request leaves the **Overdue** view once it is resolved. The breach stays on the request's record, so your lead can review it later.

#### If something goes wrong

- **The due date is clearly wrong** (for example the priority was set too high): correct the priority (see [TECH-04](tech-04-status-and-priority.md)); the SLA and due dates follow. Ask your lead before you change a due date by hand.
- **Many requests are overdue at once:** tell your lead. There may be an outage that needs an announcement and a problem record (see [TECH-08](tech-08-link-requests-and-problems.md)).
- **A request keeps breaching because the requester does not answer:** follow your desk's rule for unanswered requests, for example close it after three reminders with the closure code **No response**.

#### Related SOPs

- [TECH-01 Use the request list and views](tech-01-request-list-and-views.md)
- [TECH-04 Change status and priority](tech-04-status-and-priority.md)
- [TECH-09 Resolve and close a request](tech-09-resolve-and-close.md)
