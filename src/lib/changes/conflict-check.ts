// Phase 206: Actions > Refresh schedule conflicts, as the reference has it. Ours are worked out each
// time the change opens, so the item checks again on the spot and says what it found. Pure.

export function conflictCheckMessage(scheduled: boolean, problems: { freezes: number; outsideMaintenance: boolean; overlapping: number }): string {
  if (!scheduled) return "Schedule conflicts checked: the change has no scheduled start and end yet, so there is nothing to check.";
  const found: string[] = [];
  if (problems.freezes) found.push(problems.freezes === 1 ? "a freeze window" : `${problems.freezes} freeze windows`);
  if (problems.outsideMaintenance) found.push("the maintenance windows");
  if (problems.overlapping) found.push(problems.overlapping === 1 ? "another change at the same time" : `${problems.overlapping} other changes at the same time`);
  if (!found.length) return "Schedule conflicts checked: none. The schedule is clear of freeze windows, within the maintenance windows that apply, and no other change is scheduled at the same time.";
  return `Schedule conflicts checked: ${found.length === 1 ? found[0] : `${found.slice(0, -1).join(", ")} and ${found[found.length - 1]}`}, as shown below.`;
}
