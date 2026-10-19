"use client";

import { useState } from "react";
import { formCheckboxes } from "./select-all";

/**
 * Opens the label sheet for the assets ticked in the same form. Pass `form` (the form's id)
 * when the button sits outside the <form> element, and `className` to restyle the button.
 */
export function PrintSelectedLabels({ name = "ids", className, form }: { name?: string; className?: string; form?: string }) {
  const [message, setMessage] = useState("");
  return (
    <span className="inline-flex items-center gap-2">
      <button
        type="button"
        form={form}
        className={className ?? "rounded-md border border-slate-300 bg-white px-3 py-1.5 text-sm hover:bg-slate-50"}
        onClick={(e) => {
          const owner = e.currentTarget.form;
          const ids = owner ? formCheckboxes(owner, name).filter((b) => b.checked).map((b) => b.value) : [];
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
