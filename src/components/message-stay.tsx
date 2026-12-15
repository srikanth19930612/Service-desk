"use client";

// Phase 359: the person's "Message duration" (My account > Accessibility), for the client
// components whose messages close by themselves.
import { useSyncExternalStore } from "react";
import { messageStayMs } from "@/lib/message-stay";

const setting = () => document.documentElement.dataset.messages;
const noSubscribe = () => () => {};

/** How long a message with this standard time stays for the person; null: until they close it. */
export const messageTimeoutMs = (standardMs: number) => messageStayMs(setting(), standardMs);

/** A Close button for a message that stays until closed; nothing while messages close by themselves. */
export function CloseMessage({ onClose, className }: { onClose: () => void; className?: string }) {
  const stays = useSyncExternalStore(noSubscribe, () => setting() === "stay", () => false);
  if (!stays) return null;
  return (
    <button type="button" onClick={onClose} className={className ?? "rounded px-1.5 text-xs font-semibold text-sd-muted underline hover:text-sd-title"}>
      Close message
    </button>
  );
}
