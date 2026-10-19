"use client";

/**
 * The checkboxes named `name` that belong to the form, including row boxes joined to it with
 * a form attribute from outside the <form> element (form.elements covers those; querySelectorAll does not).
 */
export function formCheckboxes(form: HTMLFormElement, name: string): HTMLInputElement[] {
  const item = form.elements.namedItem(name);
  const items: Node[] = item instanceof RadioNodeList ? [...item] : item ? [item] : [];
  return items.filter((el): el is HTMLInputElement => el instanceof HTMLInputElement && el.type === "checkbox");
}

/**
 * A checkbox that ticks or clears every checkbox with the given name in the same form. Pass
 * `form` (the form's id) when the checkbox sits outside the <form> element.
 */
export function SelectAll({ name, label = "Select all", form }: { name: string; label?: string; form?: string }) {
  return (
    <input
      type="checkbox"
      aria-label={label}
      form={form}
      onChange={(e) => {
        const owner = e.currentTarget.form;
        if (!owner) return;
        for (const box of formCheckboxes(owner, name)) box.checked = e.currentTarget.checked;
      }}
    />
  );
}
