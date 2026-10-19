// Closure rule "confirm user acknowledgement": the technician ticks that the requester accepted
// the fix before resolving or closing. Rendered only when the rule is on.
import { FieldError } from "@/components/action-form";

export function AcknowledgeBox({ show, id = "acknowledged" }: { show: boolean; id?: string }) {
  if (!show) return null;
  return (
    <div className="space-y-1">
      <label htmlFor={id} className="flex items-center gap-2 text-[0.8667rem] text-slate-700">
        <input id={id} type="checkbox" name="acknowledged" />
        The requester accepted the fix
      </label>
      <FieldError name="acknowledged" />
    </div>
  );
}
