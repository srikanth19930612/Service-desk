"use client";

/** A checkbox that ticks or clears every checkbox with the given name in the same form. */
export function SelectAll({ name, label = "Select all" }: { name: string; label?: string }) {
  return (
    <input
      type="checkbox"
      aria-label={label}
      onChange={(e) => {
        const form = e.currentTarget.form;
        if (!form) return;
        for (const box of form.querySelectorAll<HTMLInputElement>(`input[type="checkbox"][name="${name}"]`)) box.checked = e.currentTarget.checked;
      }}
    />
  );
}
