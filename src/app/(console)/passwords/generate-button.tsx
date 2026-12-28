"use client";

// Phase 512: a new password made on the spot, for a device that needs one now. It is made in the browser,
// goes nowhere and is not kept; to keep it, it is added with its server or application.
import { useRef, useState } from "react";
import { KeyRound, X } from "lucide-react";
import { Button } from "@/components/ui";
import { generatePassword, GENERATOR_DEFAULTS, GENERATOR_MAX, GENERATOR_MIN } from "@/lib/vault/generator";

const make = (length: number, symbols: boolean) => generatePassword({ length, symbols }, (v) => crypto.getRandomValues(v));

export function GenerateButton() {
  const dialog = useRef<HTMLDialogElement>(null);
  const [value, setValue] = useState("");
  const [length, setLength] = useState(GENERATOR_DEFAULTS.length);
  const [symbols, setSymbols] = useState(true);
  const [note, setNote] = useState("");
  const again = (l = length, s = symbols) => {
    setValue(make(l, s));
    setNote("");
  };
  return (
    <>
      <Button
        type="button"
        variant="secondary"
        onClick={() => {
          again();
          dialog.current?.showModal();
        }}
      >
        <KeyRound aria-hidden className="h-4 w-4" />
        Generate password
      </Button>
      <dialog ref={dialog} onClose={() => setValue("")} aria-labelledby="generate-title" className="m-auto w-[min(30rem,94vw)] rounded-lg p-0 text-left text-[0.875rem] text-sd-text shadow-xl backdrop:bg-black/40">
        <div className="flex items-center justify-between border-b border-sd-border px-5 py-3">
          <h2 id="generate-title" className="text-base font-semibold text-sd-title">
            New password
          </h2>
          <button type="button" aria-label="Close" onClick={() => dialog.current?.close()} className="inline-flex h-8 w-8 items-center justify-center rounded text-sd-muted hover:bg-slate-100">
            <X aria-hidden className="h-4 w-4" />
          </button>
        </div>
        <div className="space-y-4 p-5">
          <output data-generated aria-live="polite" className="block min-h-14 select-all break-all rounded bg-slate-100 px-4 py-3.5 text-center font-mono text-lg text-sd-title">
            {value}
          </output>
          <div className="flex flex-wrap items-center gap-2">
            <Button
              type="button"
              onClick={async () => {
                try {
                  await navigator.clipboard.writeText(value);
                  setNote("Copied.");
                } catch {
                  setNote("Your browser did not allow the copy: select it and copy it by hand.");
                }
              }}
            >
              Copy
            </Button>
            <Button type="button" variant="secondary" onClick={() => again()}>
              Make another
            </Button>
            <span role="status" className="text-xs text-sd-muted">
              {note}
            </span>
          </div>
          <div className="flex flex-wrap items-center gap-x-6 gap-y-2 text-[0.8125rem]">
            <label className="flex items-center gap-2.5">
              Length
              <input
                type="range"
                min={GENERATOR_MIN}
                max={GENERATOR_MAX}
                value={length}
                onChange={(e) => {
                  setLength(Number(e.target.value));
                  again(Number(e.target.value));
                }}
                className="w-36 accent-indigo-600"
              />
              <span className="w-6 tabular-nums">{length}</span>
            </label>
            <label className="flex items-center gap-2">
              <input
                type="checkbox"
                checked={symbols}
                onChange={(e) => {
                  setSymbols(e.target.checked);
                  again(length, e.target.checked);
                }}
                className="h-4 w-4 accent-indigo-600"
              />
              Symbols, such as ! and #
            </label>
          </div>
          <p className="text-xs text-sd-muted">It is not kept here. Set it on the device, then add it with Add hardware or Add application, or press Change on its line.</p>
        </div>
      </dialog>
    </>
  );
}
