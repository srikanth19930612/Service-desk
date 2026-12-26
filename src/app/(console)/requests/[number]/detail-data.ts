import type { Prisma } from "@/generated/prisma/client";
import { FOLLOW_UP_INCLUDE } from "@/lib/requests/follow-up-view";

export const REQUEST_DETAIL_INCLUDE = {
  requester: {
    select: {
      id: true,
      name: true,
      email: true,
      phone: true,
      mobile: true,
      jobTitle: true,
      isVip: true,
      customFields: true,
      department: { select: { name: true } },
      site: { select: { name: true } },
      // Phase 236: the side panel's Requester details.
      employeeId: true,
      reportingTo: { select: { name: true } },
      // Phase 480: where they sit, from the directory or typed by hand.
      officeLocation: true,
      company: true,
      city: true,
    },
  },
  technician: { select: { id: true, name: true } },
  createdBy: { select: { name: true } },
  cancelRequestedBy: { select: { name: true } },
  escalationRaisedBy: { select: { name: true } },
  statusSchedule: { include: { status: { select: { name: true } }, createdBy: { select: { name: true } } } },
  editor: { select: { name: true } },
  group: { select: { id: true, name: true } },
  status: true,
  priority: true,
  impact: true,
  urgency: true,
  level: true,
  mode: true,
  requestType: true,
  category: true,
  subCategory: true,
  item: true,
  site: true,
  customer: { select: { id: true, name: true } },
  serviceContract: { select: { id: true, number: true, name: true } },
  department: true,
  sla: true,
  template: { select: { name: true, questions: true, lifeCycle: { select: { name: true } } } },
  closureCode: true,
  mergedInto: { select: { number: true, kind: true } },
  mergedRequests: { select: { number: true, kind: true, subject: true } },
  // Phase 439: the closed request a late reply was written to, and the ones raised from this.
  ...FOLLOW_UP_INCLUDE,
  followers: { select: { userId: true, user: { select: { name: true } } } },
  attachments: { where: { commentId: null }, orderBy: { createdAt: "asc" as const } },
  // Parent and child requests: this request's parent, or its children (one level).
  parentLink: { include: { to: { select: { id: true, number: true, kind: true, subject: true, status: { select: { name: true } } } } } },
  childLinks: { orderBy: { createdAt: "asc" as const }, include: { from: { select: { id: true, number: true, kind: true, subject: true, status: { select: { name: true } } } } } },
} satisfies Prisma.RequestInclude;

export type RequestDetail = Prisma.RequestGetPayload<{ include: typeof REQUEST_DETAIL_INCLUDE }>;

/** Releases and contracts linked to a request, as one viewer may see them; null when they cannot see that module at all. */
export type RequestAssociations = {
  releases: { releaseId: string; kind: string; release: { number: number; title: string; status: { name: string } } }[] | null;
  contracts: { contractId: string; contract: { number: number; name: string; endDate: Date | null } }[] | null;
  /** Purchase orders raised for the request (linked from the order's page). */
  purchases?: { id: string; number: number; title: string; status: string }[] | null;
};
