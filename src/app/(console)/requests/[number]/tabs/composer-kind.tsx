"use client";

import { useState } from "react";

/** Reply vs note switch for the conversation composer. */
export function ComposerKind({ canReply, notePublicByDefault }: { canReply: boolean; notePublicByDefault: boolean }) {
  const [kind, setKind] = useState(canReply ? "REPLY" : "NOTE");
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
        <label className="flex items-center gap-1.5">
          <input type="checkbox" name="isPublic" defaultChecked={notePublicByDefault} /> Visible to requester
        </label>
      ) : null}
    </div>
  );
}
