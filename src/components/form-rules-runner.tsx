"use client";

import { useEffect, useRef } from "react";
import { evaluateFormRules, type FieldState, type FormRule, type FormValues } from "@/lib/requests/form-rules";

/** The marker for a mandatory field, shown or hidden by the form rules. */
export function RequiredMark({ required }: { required: boolean }) {
  // The runner rewrites the text, so React must not own it: set it once as inner HTML (a
  // fixed string, never user input).
  return <span data-required-mark="" dangerouslySetInnerHTML={{ __html: required ? " *" : "" }} />;
}

function readValues(form: HTMLFormElement): FormValues {
  const values: FormValues = {};
  for (const el of Array.from(form.elements) as (HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement)[]) {
    if (!el.name || el.name.startsWith("$ACTION")) continue;
    if (el instanceof HTMLSelectElement && el.multiple) values[el.name] = Array.from(el.selectedOptions).map((o) => o.value);
    // A tick list (CheckList): the ticked values, as a list that takes several gives its own.
    else if (el.closest("[data-check-list]")) {
      const ticked = (values[el.name] ??= []) as string[];
      if ((el as HTMLInputElement).checked) ticked.push(el.value);
    } else if (el instanceof HTMLInputElement && el.type === "checkbox") values[el.name] = el.checked ? "true" : "";
    else if (!(el instanceof HTMLInputElement && el.type === "file")) values[el.name] = el.value;
  }
  return values;
}

/** Sets a value the way typing would, so React and other listeners see the change. */
function fill(el: HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement, value: string) {
  if (el instanceof HTMLInputElement && el.type === "checkbox") {
    if (!el.checked && value === "true") el.click();
    return;
  }
  const proto = el instanceof HTMLSelectElement ? HTMLSelectElement.prototype : el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
  Object.getOwnPropertyDescriptor(proto, "value")?.set?.call(el, value);
  el.dispatchEvent(new Event("input", { bubbles: true }));
  el.dispatchEvent(new Event("change", { bubbles: true }));
}

/**
 * Applies form rules to the surrounding form while people fill it in. Fields it can act on
 * are wrapped in an element with `data-rule-field="<key>"`. The server applies the same rules
 * again on submit, so this is a convenience, not a safeguard.
 */
export function FormRulesRunner({ rules, base }: { rules: FormRule[]; base: FieldState }) {
  const ref = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    const form = ref.current?.closest("form");
    if (!form || rules.length === 0) return;
    let running = false;
    const run = () => {
      if (running) return;
      running = true;
      try {
        const { state, filled } = evaluateFormRules(rules, readValues(form), base);
        for (const [key, s] of Object.entries(state)) {
          let wrapper = form.querySelector<HTMLElement>(`[data-rule-field="${CSS.escape(key)}"]`);
          if (!wrapper) {
            const named = form.elements.namedItem(key);
            const control = named instanceof RadioNodeList ? named[0] : named;
            wrapper = control instanceof HTMLElement ? control.closest<HTMLElement>(".field") : null;
            const label = wrapper?.querySelector<HTMLElement>(".field-label");
            if (label && !label.querySelector("[data-required-mark]")) {
              const mark = document.createElement("span");
              mark.setAttribute("data-required-mark", "");
              label.appendChild(mark);
            }
          }
          if (!wrapper) continue;
          wrapper.hidden = s.hidden;
          // Text, not just visibility: labels are read by their text.
          wrapper.querySelectorAll<HTMLElement>("[data-required-mark]").forEach((m) => (m.textContent = s.required ? " *" : ""));
        }
        for (const [key, value] of Object.entries(filled)) {
          const named = form.elements.namedItem(key);
          // In a tick list, the box with that value.
          const el = named instanceof RadioNodeList ? [...named].find((n) => n instanceof HTMLInputElement && n.type === "checkbox" && n.value === value) : named;
          if (el instanceof HTMLInputElement && el.closest("[data-check-list]")) {
            if (!el.checked && el.value === value) el.click();
            continue;
          }
          if (el instanceof HTMLInputElement || el instanceof HTMLSelectElement || el instanceof HTMLTextAreaElement) fill(el, value);
        }
      } finally {
        running = false;
      }
    };
    run();
    form.addEventListener("input", run);
    form.addEventListener("change", run);
    return () => {
      form.removeEventListener("input", run);
      form.removeEventListener("change", run);
    };
  }, [rules, base]);
  return <span ref={ref} hidden />;
}
