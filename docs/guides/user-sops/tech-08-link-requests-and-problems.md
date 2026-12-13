# TECH-08 Link related requests and problems

**Purpose:** Group requests about the same issue, and connect them to a problem when the cause needs deeper work, so the fix and the communication happen once.

**Who:** Technicians.

#### Before you start

- Open the main request: the first or best-described report of the issue.
- Find the reference numbers of the related requests, for example by searching the request list (see [TECH-01](tech-01-request-list-and-views.md)).

#### Steps

To link related requests:

**1.** In **Properties** on the right, scroll to **Associations**. Next to **Linked requests**, select **Attach**.

**2.** In **Request numbers**, type the numbers of the related requests, separated by commas. They become this request's children.

**3.** Add a **Comment (optional)** that says why they belong together, then select **Link requests**.

![Linking a related request](images/tech-08-link-requests.png)

To connect the request to a problem:

**4.** Open the **Details** tab and find the **Problem** card.

**5.** If a problem record already exists, type its number in **Problem number** and select **Link to problem**. If not, and the issue keeps coming back or needs a root-cause search, select **Create a problem from this request**.

![The Problem card on the Details tab](images/tech-08-problem-card.png)

#### What you see when it worked

**Linked requests** lists the linked requests with their numbers and subjects; each one is a link. On a child request, the parent shows instead. A linked problem shows in the **Problem** card.

![The linked request under Associations](images/tech-08-linked.png)

#### If something goes wrong

- **Attach is not shown next to Linked requests:** this request is itself the child of another request. Open the parent and link from there, or detach it first.
- **A number is refused:** check that the request exists and that you may see it. A request cannot be linked to itself.
- **The requests are really the same report twice:** use **Merge** from the **Actions** menu instead, so one request remains.

#### Related SOPs

- [TECH-01 Use the request list and views](tech-01-request-list-and-views.md)
- [TECH-09 Resolve and close a request](tech-09-resolve-and-close.md)
