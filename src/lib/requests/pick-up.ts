// Phase 305: as in the reference, Pick up takes unassigned requests only. A request someone else holds
// is given to another technician with Assign; Pick up (on the request page or in the list) refuses it.

/** Whether the request page offers Pick up: only while the request has no technician. Pure. */
export function offersPickUp(request: { technicianId: string | null }): boolean {
  return request.technicianId == null;
}

/** The refusal when the request already has another technician (who may have taken it meanwhile). */
export function pickedUpMessage(name: string): string {
  return `Already assigned to ${name}. Use Assign to give it to someone else.`;
}
