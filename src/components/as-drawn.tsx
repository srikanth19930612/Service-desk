"use client";

import { Fragment, useEffect, useRef, useState, type ReactNode } from "react";
import { RICH_TEXT_EDITED } from "@/lib/rich-text/text";

/**
 * Phase 397: a form's fields together with the mark of what the page had seen when they were drawn
 * (`name`, the hidden field `seenOptions` reads). Another action on the page draws it again with a
 * newer mark, but text the person is writing stays as it was: sent with the newer mark, it would
 * replace a colleague's change without a word. So from the person's first change the mark stays the
 * one their fields were drawn with; until then a newer mark draws the fields again, so an untouched
 * choice does not stay old either. A successful save starts afresh (ActionForm draws its fields again).
 */
export function AsDrawn({ name, mark, children }: { name: string; mark: string; children: ReactNode }) {
  const field = useRef<HTMLInputElement>(null);
  const [kept, setKept] = useState<string | null>(null);
  useEffect(() => {
    const form = field.current?.form;
    if (!form) return;
    const keep = () => setKept((k) => k ?? mark);
    const events = ["input", "change", RICH_TEXT_EDITED];
    for (const e of events) form.addEventListener(e, keep);
    return () => {
      for (const e of events) form.removeEventListener(e, keep);
    };
  }, [mark]);
  const shown = kept ?? mark;
  return (
    <Fragment key={shown}>
      <input ref={field} type="hidden" name={name} value={shown} />
      {children}
    </Fragment>
  );
}
