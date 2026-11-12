// The Close menu of the change and release lists (the reference's Close on the list toolbar): the
// controls belong to the list's bulk form. Completed is for records already in their last stage,
// Cancelled for any open one and needs a reason; the closure code and comments are optional.
import { ChevronDown } from "lucide-react";
import { listToolButton } from "@/components/screens";
import { cx } from "@/components/ui";

const control = "mt-1 block w-full rounded border border-sd-input bg-white px-2 text-[0.8rem] text-sd-text focus:border-indigo-500 focus:outline-none";

export function ListCloseMenu({ form, noun, closeStage, codes }: { form: string; noun: "change" | "release"; closeStage: string; codes: { id: string; name: string }[] }) {
  return (
    <details data-menu="close" className="relative">
      <summary className={cx(listToolButton, "cursor-pointer list-none")}>
        Close
        <ChevronDown className="h-3 w-3" aria-hidden />
      </summary>
      {/* On a phone the button sits near the right edge: the panel spans the screen instead of running off it. */}
      <div className="absolute left-0 top-full z-30 mt-1 w-80 space-y-2 rounded-md border border-sd-border bg-white p-3 shadow-lg max-sm:fixed max-sm:inset-x-4 max-sm:top-auto max-sm:w-auto">
        <fieldset className="text-[0.8rem] text-sd-muted">
          <legend>Status</legend>
          <label className="mt-1 flex items-center gap-2 text-sd-text">
            <input type="radio" form={form} name="closeAs" value="completed" defaultChecked className="accent-indigo-600" />
            Completed
          </label>
          <label className="flex items-center gap-2 text-sd-text">
            <input type="radio" form={form} name="closeAs" value="cancelled" className="accent-indigo-600" />
            Cancelled
          </label>
        </fieldset>
        <p className="text-[0.7333rem] text-sd-muted">
          Completed closes the {noun}s already in their {closeStage} stage; Cancelled closes any open {noun} and needs a status comment.
        </p>
        <label className="block text-[0.8rem] text-sd-muted">
          Status comment
          <textarea form={form} name="closeComment" rows={2} className={cx(control, "py-1")} />
        </label>
        <label className="block text-[0.8rem] text-sd-muted">
          Closure code
          <select form={form} name="closureCodeId" defaultValue="" className={cx(control, "h-[1.7333rem]")}>
            <option value="">Keep as it is</option>
            {codes.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>
        </label>
        <label className="block text-[0.8rem] text-sd-muted">
          Closure comments
          <textarea form={form} name="closureComments" rows={2} className={cx(control, "py-1")} />
        </label>
        <button type="submit" form={form} name="op" value="close" className={listToolButton}>
          Close {noun}s
        </button>
      </div>
    </details>
  );
}
