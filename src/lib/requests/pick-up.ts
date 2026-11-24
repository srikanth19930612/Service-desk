// Phase 305: as in the reference, Pick up takes unassigned requests only. A request someone else holds
// is given to another technician with Assign; Pick up (on the request page or in the list) refuses it.
// Phase 306/307: problems, changes and releases alike (their technician, owner or engineer).

/** Whether a record's page offers Pick up: only while nobody holds it. Pure. */
export function offersPickUp(holderId: string | null): boolean {
  return holderId == null;
}

/** The refusal when the record already has another holder (who may have taken it meanwhile). */
export function pickedUpMessage(name: string): string {
  return `Already assigned to ${name}. Use Assign to give it to someone else.`;
}
