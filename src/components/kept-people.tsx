import { REMOVE_KEPT_FIELD } from "@/lib/group-members";

/**
 * Phase 310: people a form keeps but cannot list to tick (switched off since, or no longer fit to be
 * picked), named with a Remove box each, so they can be taken off without switching them back on first.
 */
export function KeptPeople({ people, intro, note }: { people: { id: string; name: string }[]; intro: string; note?: string }) {
  if (!people.length) return null;
  return (
    <div role="group" aria-label={intro} className="mb-2 rounded-md border border-amber-300 bg-amber-50 px-3 py-2 text-xs text-amber-900">
      <p className="mb-1">{intro} Tick Remove to take them off when you save.</p>
      <ul className="space-y-1">
        {people.map((p) => (
          <li key={p.id} className="flex items-center gap-2">
            <span className="font-medium">{p.name}</span>
            <label className="flex items-center gap-1">
              <input type="checkbox" name={REMOVE_KEPT_FIELD} value={p.id} aria-label={`Remove ${p.name}`} className="h-3.5 w-3.5" />
              Remove
            </label>
          </li>
        ))}
      </ul>
      {note ? <p className="mt-1">{note}</p> : null}
    </div>
  );
}
