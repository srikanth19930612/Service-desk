"use client";

// Phase 345: a representative's chat queue. It asks the server every few seconds while the tab is
// in view (which also keeps them counted as online) and lists the chats waiting for them and the
// ones they are in.
import Link from "next/link";
import { useEffect, useState, useTransition } from "react";
import { acceptChatAction } from "@/lib/chat/actions";
import type { ChatQueue } from "@/lib/chat/service";

export function ChatQueueList({ initial, pollMs }: { initial: ChatQueue; pollMs: number }) {
  const [queue, setQueue] = useState(initial);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    let stopped = false;
    const load = async () => {
      const res = await fetch("/api/chat/queue", { cache: "no-store" });
      if (res.ok) setQueue((await res.json()) as ChatQueue);
    };
    const tick = async () => {
      if (stopped) return;
      if (document.visibilityState === "visible") await load().catch(() => undefined);
      if (!stopped) timer = setTimeout(tick, pollMs);
    };
    timer = setTimeout(tick, pollMs);
    return () => {
      stopped = true;
      if (timer) clearTimeout(timer);
    };
  }, [pollMs]);

  const accept = (id: string) =>
    start(async () => {
      const r = await acceptChatAction(id);
      if (r?.error) setError(r.error);
    });

  return (
    <div className="grid gap-5 lg:grid-cols-2">
      <section aria-labelledby="chats-waiting" className="rounded-xl bg-white shadow-card">
        <h2 id="chats-waiting" className="border-b border-sd-border px-4 py-3 text-[1rem] font-bold text-sd-title">
          Waiting ({queue.waiting.length})
        </h2>
        {queue.waiting.length ? (
          <ul>
            {queue.waiting.map((c) => (
              <li key={c.id} data-chat={c.topic} className="flex items-center gap-3 border-b border-sd-border px-4 py-3 last:border-b-0">
                <span className="min-w-0 flex-1">
                  <span className="block truncate font-medium text-sd-title">{c.topic}</span>
                  <span className="block text-xs text-sd-muted">
                    {c.requester}
                    {c.group ? ` · ${c.group}` : ""} · since {new Date(c.since).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}
                  </span>
                </span>
                <button type="button" disabled={pending} onClick={() => accept(c.id)} className="rounded-md bg-indigo-600 px-3 py-1.5 text-sm font-semibold text-white hover:bg-indigo-700 disabled:opacity-60">
                  Accept
                </button>
              </li>
            ))}
          </ul>
        ) : (
          <p className="px-4 py-3 text-sm text-sd-muted">{queue.online ? "No chats waiting." : "You are offline: switch to Online to be offered chats."}</p>
        )}
        {error ? (
          <p role="alert" className="px-4 pb-3 text-sm text-red-600">
            {error}
          </p>
        ) : null}
      </section>
      <section aria-labelledby="chats-mine" className="rounded-xl bg-white shadow-card">
        <h2 id="chats-mine" className="border-b border-sd-border px-4 py-3 text-[1rem] font-bold text-sd-title">
          My chats ({queue.mine.length})
        </h2>
        {queue.mine.length ? (
          <ul>
            {queue.mine.map((c) => (
              <li key={c.id} className="border-b border-sd-border px-4 py-3 last:border-b-0">
                <Link href={`/chats/${c.id}`} className="font-medium text-indigo-700 hover:underline">
                  {c.topic}
                </Link>
                <span className="block text-xs text-sd-muted">{c.requester}</span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="px-4 py-3 text-sm text-sd-muted">You are not in any chat.</p>
        )}
      </section>
    </div>
  );
}
