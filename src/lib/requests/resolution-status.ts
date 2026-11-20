// Phase 249: the reference's Resolution form sets the request's status with the resolution ("Request
// Status"). The choices are the statuses the request's life cycle allows from where it is (the side
// panel's own); completed ones only for people who may close requests. Pure.

export type StatusChoice = { value: string; label: string; statusType: string; systemKey: string | null };

/**
 * The form's choices and the one picked at first: Resolved when it is offered (as the form always
 * resolved by default), else the current status, which saves the resolution alone.
 */
export function resolutionStatusChoices(choices: readonly StatusChoice[], currentId: string, canClose: boolean) {
  const offered = choices.filter((s) => s.value === currentId || s.statusType !== "COMPLETED" || canClose);
  const resolved = offered.find((s) => s.systemKey === "resolved" && s.value !== currentId);
  return {
    options: offered.map((s) => ({ value: s.value, label: s.value === currentId ? `${s.label} (as now)` : s.label })),
    defaultValue: resolved?.value ?? currentId,
  };
}
