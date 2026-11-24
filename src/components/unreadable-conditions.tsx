/**
 * Phase 289: a rule's stored conditions that can no longer be read (an operator or value the rules
 * have since tightened, a field taken out). The editor shows the rest; saving keeps only what it shows.
 * Phase 294: the same for a rule's actions (`noun="action"`, with what happens to the rule meanwhile).
 */
export function UnreadableConditions({
  items,
  noun = "condition",
  effect = "and the rule does not run until it is saved again",
}: {
  items: string[];
  noun?: "condition" | "action";
  effect?: string;
}) {
  if (!items.length) return null;
  return (
    <div role="alert" className="mb-2 rounded-md border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-900">
      <p className="font-medium">
        {items.length === 1 ? `One ${noun}` : `${items.length} ${noun}s`} of this rule can no longer be read, {effect}:
      </p>
      <ul className="mt-1 list-disc pl-5">
        {items.map((t, i) => (
          <li key={i}>
            <code className="text-xs">{t}</code>
          </li>
        ))}
      </ul>
      <p className="mt-1">Saving keeps only the {noun}s shown below. Add them again first if they are still wanted.</p>
    </div>
  );
}
