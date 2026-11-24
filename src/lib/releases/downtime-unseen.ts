// Phase 313: a release downtime's "Associated changes" lists only the release's changes the person may
// see that are not in the trash, and the save keeps the others (Phase 282): those outside the person's
// access, moved to the trash, or no longer among the release's changes. These say so. Pure.

/** The note under the edit form's "Associated changes", or null when every association is listed. */
export function keptChangesNote(kept: number): string | null {
  if (kept <= 0) return null;
  return kept === 1
    ? "1 more associated change is not listed here (outside your access, in the trash or no longer this release's) and stays associated when you save."
    : `${kept} more associated changes are not listed here (outside your access, in the trash or no longer this release's) and stay associated when you save.`;
}

/** The downtime row's "Changes:" line: the changes the form lists, and how many others are associated. */
export function associatedChangesLine(listed: readonly string[], unlisted: number): string | null {
  const parts = [...listed];
  if (unlisted > 0) parts.push(listed.length ? `${unlisted} more not listed` : `${unlisted} not listed`);
  return parts.length ? `Changes: ${parts.join(", ")}` : null;
}
