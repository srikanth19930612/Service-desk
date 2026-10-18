# Sixth pin-to-pin review: the self-service portal (2026-10-18)

The reference's self-service portal cannot be opened without a requester account, and we do
not create accounts or sign in there. This pass therefore reads the reference's Requester
Portal Settings and Requester Portal Customization pages, which list what the portal can do,
and compares them with ours. Nothing was saved, changed or submitted in the reference.

## Gaps to build (Phase 28)
1. Raising requests on behalf of others: choose who (same department, same site or
   everyone), not just the same department.
2. Cancelling: either cancel directly (as now) or only ask the technician to cancel.
3. Requesters editing their own open requests (subject and description): off, incidents
   only, service requests only, or both.
4. Hiding the default template from requesters.
5. Reminders for requesters on their own requests.
6. Requesters adding people to be kept informed when they reply (chosen from their
   department, their site or everyone).
7. Service costs shown to requesters and, separately, to approvers.
8. Choosing what portal search looks in: announcements, solutions, request templates and
   the person's own requests.
9. Requesters editing their own profile (phone, mobile, job title).

## Status (2026-10-18)
All nine gaps above are built in Phase 28 (see docs/SPEC.md).

## Already matched
Closing resolved requests, approvals shown to requesters, portal welcome text, catalog,
attachments, knowledge base search, announcements, department requests (read-only), my
assets, surveys.

## Left out (separate decisions)
The portal page builder ("Requester Portal Customization" with code-based pages), Ask Zia as
the landing page, "show only associated assets" and auto-adding a requester's assets to
email requests (our portal request form has no asset field).
