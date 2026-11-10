"use client";

import { useState } from "react";

/** Recovery codes, shown once: copy them or save them as a text file before leaving the page. */
export function RecoveryCodes({ codes }: { codes: string[] }) {
  const [copied, setCopied] = useState(false);
  const text = `${codes.join("\n")}\n`;
  const download = () => {
    const url = URL.createObjectURL(new Blob([text], { type: "text/plain" }));
    const a = Object.assign(document.createElement("a"), { href: url, download: "service-desk-recovery-codes.txt" });
    a.click();
    URL.revokeObjectURL(url);
  };
  return (
    <section aria-labelledby="recovery-codes-title" className="rounded-md border border-amber-300 bg-amber-50 p-4">
      <h3 id="recovery-codes-title" className="text-sm font-semibold text-amber-900">
        Your recovery codes
      </h3>
      <p className="mt-1 text-sm text-amber-900">
        Keep them somewhere safe, away from your phone. Each one signs you in once if you lose your phone. They are not shown again.
      </p>
      <ul aria-label="Recovery codes" className="mt-3 grid grid-cols-2 gap-x-6 gap-y-1 font-mono text-sm text-slate-900">
        {codes.map((c) => (
          <li key={c}>{c}</li>
        ))}
      </ul>
      <div className="mt-3 flex gap-2">
        <button
          type="button"
          className="rounded-md border border-slate-300 bg-white px-3 py-1.5 text-sm hover:bg-slate-50"
          onClick={async () => {
            try {
              await navigator.clipboard.writeText(text);
              setCopied(true);
            } catch {
              setCopied(false);
            }
          }}
        >
          {copied ? "Copied" : "Copy codes"}
        </button>
        <button type="button" className="rounded-md border border-slate-300 bg-white px-3 py-1.5 text-sm hover:bg-slate-50" onClick={download}>
          Save as a file
        </button>
      </div>
    </section>
  );
}
