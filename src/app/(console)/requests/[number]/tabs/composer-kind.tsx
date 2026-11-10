"use client";

import Form from "next/form";
import { useRef, useState } from "react";
import { flushSync } from "react-dom";

/** Reply vs note switch for the conversation composer; `initial` is the choice it opens with. */
export function ComposerKind({
  canReply,
  notePublicByDefault,
  noteEmailTechnician = true,
  initial = "REPLY",
}: {
  canReply: boolean;
  notePublicByDefault: boolean;
  /** Whether "Email the technician" starts ticked (Request settings). */
  noteEmailTechnician?: boolean;
  initial?: "REPLY" | "NOTE";
}) {
  const [kind, setKind] = useState(canReply ? initial : "NOTE");
  return (
    <div className="flex flex-wrap items-center gap-4 text-sm">
      <input type="hidden" name="kind" value={kind} />
      {canReply ? (
        <label className="flex items-center gap-1.5">
          <input type="radio" checked={kind === "REPLY"} onChange={() => setKind("REPLY")} /> Reply all (emails the requester and everyone in Emails to notify)
        </label>
      ) : null}
      <label className="flex items-center gap-1.5">
        <input type="radio" checked={kind === "NOTE"} onChange={() => setKind("NOTE")} /> Add a note
      </label>
      {kind === "NOTE" ? (
        <>
          <label className="flex items-center gap-1.5">
            <input type="checkbox" name="isPublic" defaultChecked={notePublicByDefault} /> Visible to requester
          </label>
          {/* The marker tells the action the box was offered, so an unticked box means "no". */}
          <input type="hidden" name="emailTechnicianOffered" value="1" />
          <label className="flex items-center gap-1.5">
            <input type="checkbox" name="emailTechnician" defaultChecked={noteEmailTechnician} /> Email the technician
          </label>
        </>
      ) : null}
    </div>
  );
}

const KINDS = [
  { key: "emails", label: "Emails" },
  { key: "notes", label: "Notes" },
] as const;

/**
 * "Filter : Emails Notes" over the conversation. Ticking or unticking reloads the tab with
 * hide= for each unticked kind, keeping `keep` (an open composer) in the address.
 */
export function ConversationFilter({ action, hide, keep }: { action: string; hide: string[]; keep?: Record<string, string> }) {
  const [hidden, setHidden] = useState(() => new Set(hide));
  const form = useRef<HTMLFormElement>(null);
  const flip = (key: string) => {
    const next = new Set(hidden);
    if (next.has(key)) next.delete(key);
    else next.add(key);
    // The hidden inputs must hold the new choice before the form is sent.
    flushSync(() => setHidden(next));
    form.current?.requestSubmit();
  };
  return (
    <Form ref={form} action={action} prefetch={false} scroll={false} className="flex flex-wrap items-center gap-3 text-[0.8667rem] text-sd-text">
      <input type="hidden" name="tab" value="conversations" />
      {Object.entries(keep ?? {}).map(([k, v]) => (
        <input key={k} type="hidden" name={k} value={v} />
      ))}
      {[...hidden].map((h) => (
        <input key={h} type="hidden" name="hide" value={h} />
      ))}
      <span className="text-sd-muted">Filter :</span>
      {KINDS.map((k) => (
        <label key={k.key} className="flex items-center gap-1.5">
          <input type="checkbox" checked={!hidden.has(k.key)} onChange={() => flip(k.key)} className="h-4 w-4 accent-indigo-600" />
          {k.label}
        </label>
      ))}
    </Form>
  );
}
