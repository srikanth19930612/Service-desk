// "Assets involved" and "CIs involved" as multi-selects, for the problem, change and release
// forms. Server-safe: no hooks.
import { FieldError } from "@/components/action-form";
import { Field } from "@/components/ui";
import type { InvolvedOptions } from "@/lib/involved";
import { unseenLinks } from "@/lib/involved-unseen";

const multi = "mt-1 block w-full rounded border border-sd-input bg-white px-2 py-1 text-[0.8667rem] leading-5 text-slate-900 focus:border-indigo-500 focus:outline-none focus:ring-1 focus:ring-indigo-200";

function Multi({ name, label, options, selected, unseen, noun }: { name: string; label: string; options: { value: string; label: string }[]; selected: string[]; unseen: number; noun: string }) {
  return (
    <Field label={label} name={name} hint="Hold Ctrl (Cmd on a Mac) to pick several.">
      {/* Marks the field as present, so an empty choice clears the links. */}
      <input type="hidden" name={`${name}Present`} value="1" />
      <select name={name} id={name} multiple size={Math.min(6, Math.max(3, options.length))} defaultValue={selected} className={multi}>
        {options.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </select>
      {/* Phase 312: links outside the person's access are not offered, and the save keeps them (Phase 278). */}
      {unseen ? (
        <p className="mt-1 text-xs text-slate-500" data-unseen={name}>
          {unseen === 1
            ? `1 more linked ${noun} is outside your access: it is not listed here and stays linked when you save.`
            : `${unseen} more linked ${noun}s are outside your access: they are not listed here and stay linked when you save.`}
        </p>
      ) : null}
      <FieldError name={name} />
    </Field>
  );
}

/** The two pickers, as on the reference's problem, change and release forms. */
export function InvolvedFields({ options, assetIds = [], ciIds = [], keepsUnseen = false }: { options: InvolvedOptions; assetIds?: string[]; ciIds?: string[]; keepsUnseen?: boolean }) {
  return (
    <>
      <Multi name="assetIds" label="Assets involved" options={options.assets} selected={assetIds} unseen={keepsUnseen ? unseenLinks(assetIds, options.assets) : 0} noun="asset" />
      <Multi name="ciIds" label="CIs involved" options={options.cis} selected={ciIds} unseen={keepsUnseen ? unseenLinks(ciIds, options.cis) : 0} noun="CI" />
    </>
  );
}
