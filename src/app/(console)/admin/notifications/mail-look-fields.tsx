"use client";

import { useState } from "react";
import { FieldError } from "@/components/action-form";
import { Input } from "@/components/ui";
import type { MailColours } from "@/lib/mail/mail-colours";

/** Phase 441: the two colours of the mails to customers. Picking one switches them on. */
export function MailLookFields({ own: savedOwn, colours, organisation, name }: { own: boolean; colours: MailColours; organisation: MailColours; name: string }) {
  const [own, setOwn] = useState(savedOwn);
  const [picked, setPicked] = useState(colours);
  const shown = own ? picked : organisation;
  const pick = (over: Partial<MailColours>) => {
    setPicked({ ...shown, ...over });
    setOwn(true);
  };
  return (
    <>
      <input type="hidden" name="mailOwn" value={own ? "on" : ""} />
      <label className="flex items-center gap-2 text-sm">
        <input type="checkbox" checked={own} onChange={(e) => setOwn(e.target.checked)} /> Use my own colours for these mails
      </label>
      <div className="mt-3 flex flex-wrap items-start gap-6">
        <label className="text-sm">
          <span className="mb-1 block">Banner and button</span>
          <Input name="mailMain" type="color" value={shown.main} onChange={(e) => pick({ main: e.target.value })} className="h-10 w-20 p-1" />
          <FieldError name="mailMain" />
        </label>
        <label className="text-sm">
          <span className="mb-1 block">Present stage</span>
          <Input name="mailMark" type="color" value={shown.mark} onChange={(e) => pick({ mark: e.target.value })} className="h-10 w-20 p-1" />
          <FieldError name="mailMark" />
        </label>
        <div aria-hidden className="w-72 overflow-hidden rounded-lg border border-slate-200" style={{ backgroundColor: "#ffffff" }}>
          <div className="px-4 py-3 text-sm font-semibold" style={{ backgroundColor: shown.main, color: "#ffffff" }}>
            <span className="block text-xs font-normal">{name}</span>
            We are working on your request
          </div>
          <div className="flex gap-1.5 px-4 py-4">
            {[shown.main, shown.mark, "#dfe2ea", "#dfe2ea"].map((c, i) => (
              <span key={i} className="h-1 flex-1 rounded" style={{ backgroundColor: c }} />
            ))}
          </div>
        </div>
      </div>
    </>
  );
}