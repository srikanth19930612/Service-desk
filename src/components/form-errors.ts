"use client";

// Phase 392: after a refused save, the first field with a problem is brought into view and focused,
// and every such field is marked for screen readers. Works on the page itself, so it needs nothing
// from the fields but the messages: <p data-field-error="name"> (FieldError and Field draw them).

import { useEffect, useRef } from "react";

const FOCUSABLE = 'input:not([type="hidden"]):not([disabled]), select:not([disabled]), textarea:not([disabled]), button:not([disabled]), [contenteditable="true"], [tabindex="0"]';
/** Room kept above and below a field: the page's top bar and a form's button bar stay over the page. */
const ABOVE = 88;
const BELOW = 96;
let ids = 0;

const usable = (el: Element | null | undefined): el is HTMLElement => el instanceof HTMLElement && el.matches(FOCUSABLE);

/** The control a message is about: the one of that name, else the one just before the message. */
export function controlOf(form: HTMLFormElement, message: HTMLElement): HTMLElement | null {
  const name = message.dataset.fieldError ?? "";
  const named = name ? form.elements.namedItem(name) : null;
  const candidates = named instanceof RadioNodeList ? [...named] : named ? [named] : [];
  const byName = candidates.find((c) => c instanceof Element && usable(c));
  if (byName) return byName as HTMLElement;
  // A picker keeps its value in a hidden field; what the person uses is beside the message.
  const field = message.closest(".field");
  if (field) return field.querySelector<HTMLElement>(FOCUSABLE);
  const inside = message.querySelector<HTMLElement>(FOCUSABLE);
  if (inside) return inside;
  const before = [...(message.parentElement?.querySelectorAll<HTMLElement>(FOCUSABLE) ?? [])].filter((el) => message.compareDocumentPosition(el) & Node.DOCUMENT_POSITION_PRECEDING);
  return before[before.length - 1] ?? null;
}

/** Takes the marks of an earlier refused save off the form's fields. */
function clearMarks(form: HTMLFormElement) {
  for (const el of form.querySelectorAll("[data-error-marked]")) {
    el.removeAttribute("aria-invalid");
    const own = el.getAttribute("data-error-marked");
    const left = (el.getAttribute("aria-describedby") ?? "").split(/\s+/).filter((id) => id && id !== own);
    if (left.length) el.setAttribute("aria-describedby", left.join(" "));
    else el.removeAttribute("aria-describedby");
    el.removeAttribute("data-error-marked");
  }
}

/** Marks the fields the messages are about and goes to the first; returns the names that have a message on the page. */
export function showFieldErrors(form: HTMLFormElement, { focus = true }: { focus?: boolean } = {}): Set<string> {
  clearMarks(form);
  const messages = [...form.querySelectorAll<HTMLElement>("[data-field-error]")];
  let first: { message: HTMLElement; control: HTMLElement | null } | null = null;
  for (const message of messages) {
    const control = controlOf(form, message);
    if (control && !control.hasAttribute("data-error-marked")) {
      message.id ||= `field-error-${++ids}`;
      control.setAttribute("aria-invalid", "true");
      control.setAttribute("aria-describedby", [control.getAttribute("aria-describedby"), message.id].filter(Boolean).join(" "));
      control.setAttribute("data-error-marked", message.id);
    }
    first ??= { message, control };
  }
  if (first && focus) {
    // A field inside a folded section is of no use folded.
    for (let d = first.message.closest("details"); d; d = d.parentElement?.closest("details") ?? null) d.open = true;
    const target = first.control ?? first.message;
    const top = target.getBoundingClientRect().top;
    const bottom = first.message.getBoundingClientRect().bottom;
    if (top < ABOVE || bottom > window.innerHeight - BELOW) target.scrollIntoView({ block: "center" });
    if (!first.control) first.message.tabIndex = -1;
    target.focus({ preventScroll: true });
  }
  return new Set(messages.map((m) => m.dataset.fieldError ?? ""));
}

/** The same for a form that keeps its own state: put the returned ref on the form, and mark its messages with data-field-error. */
export function useFieldErrorFocus(state: { fieldErrors?: Record<string, string[] | undefined> } | undefined) {
  const form = useRef<HTMLFormElement>(null);
  useEffect(() => {
    if (form.current && state?.fieldErrors) showFieldErrors(form.current);
  }, [state]);
  return form;
}
