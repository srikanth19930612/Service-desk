"use client";

import { useState } from "react";

/** Opens the label sheet for the assets ticked in the same form. */
export function PrintSelectedLabels({ name = "ids" }: { name?: string }) {
  const [message, setMessage] = useState("");
  return (
    <span className="inline-flex items-center gap-2">
      <button
        type="button"
        className="rounded-md border border-slate-300 bg-white px-3 py-1.5 text-sm hover:bg-slate-50"
        onClick={(e) => {
          const form = e.currentTarget.form;
          const ids = form ? [...form.querySelectorAll<HTMLInputElement>(`input[type="checkbox"][name="${name}"]:checked`)].map((b) => b.value) : [];
          if (!ids.length) {
            setMessage("Select at least one asset.");
            return;
          }
          setMessage("");
          window.open(`/print/asset-labels?ids=${ids.map(encodeURIComponent).join(",")}`, "_blank", "noopener");
        }}
      >
        Print labels
      </button>
      {message ? <span className="text-sm text-red-600">{message}</span> : null}
    </span>
  );
}
