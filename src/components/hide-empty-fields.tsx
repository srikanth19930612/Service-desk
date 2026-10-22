"use client";

import { useState, type ReactNode } from "react";
import { HIDE_EMPTY_COOKIE } from "@/lib/hide-empty";

/**
 * The reference's "Hide empty fields" switch on a request's details: rows with no value
 * (DetailRow marks them data-empty) drop out of the sections below it.
 */
export function HideEmptyFields({ initial, children }: { initial: boolean; children: ReactNode }) {
  const [hide, setHide] = useState(initial);
  return (
    <div data-hide-empty={hide ? "" : undefined} className={hide ? "[&_[data-empty]]:hidden" : undefined}>
      <label className="mb-2 flex items-center justify-end gap-2 text-[0.8667rem] text-slate-600">
        <input
          type="checkbox"
          checked={hide}
          onChange={(e) => {
            const on = e.currentTarget.checked;
            setHide(on);
            document.cookie = `${HIDE_EMPTY_COOKIE}=${on ? 1 : 0}; path=/; max-age=31536000; samesite=lax`;
          }}
        />
        Hide empty fields
      </label>
      {children}
    </div>
  );
}
