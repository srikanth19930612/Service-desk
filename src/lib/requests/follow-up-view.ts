/** Phase 439: the request this one follows and the ones raised from it (see ./follow-up), for the request pages. */
export const FOLLOW_UP_INCLUDE = {
  followUpOf: { select: { id: true, number: true, kind: true, isDeleted: true, requesterId: true, createdById: true } },
  followUps: { where: { isDeleted: false }, orderBy: { number: "asc" as const }, select: { id: true, number: true, kind: true, requesterId: true, createdById: true } },
};
