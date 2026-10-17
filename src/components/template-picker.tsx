"use client";

import { useId } from "react";

/**
 * Fills a textarea from a list of already-filled templates. It only changes the text box;
 * nothing is sent until the user submits the form.
 */
export function TemplatePicker({ target, templates, label = "Insert template" }: { target: string; templates: { id: string; name: string; text: string }[]; label?: string }) {
  const id = useId();
  if (templates.length === 0) return null;
  return (
    <div className="flex items-center gap-2 text-sm">
      <label htmlFor={id} className="text-slate-600">
        {label}
      </label>
      <select
        id={id}
        value=""
        className="rounded-md border border-slate-300 px-2 py-1 text-sm"
        onChange={(e) => {
          const chosen = templates.find((t) => t.id === e.target.value);
          const box = e.currentTarget.form?.querySelector<HTMLTextAreaElement>(`textarea[name="${target}"]`);
          if (!chosen || !box) return;
          box.value = box.value.trim() ? `${box.value.trimEnd()}\n\n${chosen.text}` : chosen.text;
          box.focus();
        }}
      >
        <option value="">Choose…</option>
        {templates.map((t) => (
          <option key={t.id} value={t.id}>
            {t.name}
          </option>
        ))}
      </select>
    </div>
  );
}
