import { REMOVE_KEPT_FIELD } from "@/lib/group-members";

/**
 * Phase 310: what a form keeps but cannot list to tick (people switched off since, or no longer fit
 * to be picked; Phase 311: groups switched off), named with a Remove box each, so it can be taken off
 * without switching it back on first.
 */
export function KeptEntries({ entries, intro, note }: { entries: { id: string; name: string }[]; intro: string; note?: string }) {
  if (!entries.length) return null;
  return (
    <div role="group" aria-label={intro} className="mb-2 rounded-md border border-amber-300 bg-amber-50 px-3 py-2 text-xs text-amber-900">
      <p className="mb-1">{intro} Tick Remove to take them off when you save.</p>
      <ul className="space-y-1">
        {entries.map((e) => (
          <li key={e.id} className="flex items-center gap-2">
            <span className="font-medium">{e.name}</span>
            <label className="flex items-center gap-1">
              <input type="checkbox" name={REMOVE_KEPT_FIELD} value={e.id} aria-label={`Remove ${e.name}`} className="h-3.5 w-3.5" />
              Remove
            </label>
          </li>
        ))}
      </ul>
      {note ? <p className="mt-1">{note}</p> : null}
    </div>
  );
}
