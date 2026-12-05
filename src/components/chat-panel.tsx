"use client";

// Phase 345: one live chat's messages and its message box. It asks the server for new messages
// every few seconds (GET /api/chat/<id>?after=<seq>) while the tab is in view and the chat is
// open, and sends with a server action, so a poll in flight never holds up a message.
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState, useTransition } from "react";
import { sendChatMessage } from "@/lib/chat/actions";
import type { ChatUpdate } from "@/lib/chat/service";

type Message = ChatUpdate["messages"][number];

export function ChatPanel({ chatId, initial, pollMs, maxLength }: { chatId: string; initial: ChatUpdate; pollMs: number; maxLength: number }) {
  const router = useRouter();
  const [messages, setMessages] = useState<Message[]>(initial.messages);
  const [state, setState] = useState({ status: initial.status, agentName: initial.agentName, requestNumber: initial.requestNumber });
  const [text, setText] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const last = useRef(initial.messages.at(-1)?.seq ?? 0);
  const list = useRef<HTMLOListElement>(null);

  const merge = useCallback((u: ChatUpdate) => {
    if (u.messages.length) {
      last.current = Math.max(last.current, ...u.messages.map((m) => m.seq));
      setMessages((prev) => {
        const seen = new Set(prev.map((m) => m.seq));
        return [...prev, ...u.messages.filter((m) => !seen.has(m.seq))];
      });
    }
    setState((prev) => {
      if (prev.status !== u.status || prev.agentName !== u.agentName || prev.requestNumber !== u.requestNumber) {
        // Picked up, ended or put on a request: the page around the chat (its buttons) changes too.
        queueMicrotask(() => router.refresh());
        return { status: u.status, agentName: u.agentName, requestNumber: u.requestNumber };
      }
      return prev;
    });
  }, [router]);

  const poll = useCallback(async () => {
    const res = await fetch(`/api/chat/${chatId}?after=${last.current}`, { cache: "no-store" });
    if (res.ok) merge((await res.json()) as ChatUpdate);
  }, [chatId, merge]);

  useEffect(() => {
    if (state.status === "ENDED") return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let stopped = false;
    const tick = async () => {
      if (stopped) return;
      if (document.visibilityState === "visible") await poll().catch(() => undefined);
      if (!stopped) timer = setTimeout(tick, pollMs);
    };
    timer = setTimeout(tick, pollMs);
    const onVisible = () => {
      if (document.visibilityState === "visible") void poll().catch(() => undefined);
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      stopped = true;
      if (timer) clearTimeout(timer);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [poll, pollMs, state.status]);

  useEffect(() => {
    list.current?.lastElementChild?.scrollIntoView({ block: "nearest" });
  }, [messages.length]);

  const submit = () => {
    const body = text.trim();
    if (!body) return;
    start(async () => {
      const r = await sendChatMessage(chatId, body);
      if (r?.error) {
        setError(r.error);
        return;
      }
      setError(null);
      setText("");
      await poll().catch(() => undefined);
    });
  };

  const open = state.status !== "ENDED";
  return (
    <section aria-label="Chat" data-chat-status={state.status} className="flex min-h-0 flex-col rounded-xl bg-white shadow-card">
      <p role="status" className="border-b border-sd-border px-4 py-2.5 text-[0.8125rem] text-sd-muted">
        {state.status === "WAITING"
          ? "Waiting for someone to pick up your chat…"
          : state.status === "ACTIVE"
            ? `Chatting with ${state.agentName ?? "the desk"}.`
            : "This chat has ended."}
        {state.requestNumber ? <span className="ml-1">It is on request #{state.requestNumber}.</span> : null}
      </p>
      <ol ref={list} aria-live="polite" className="h-[22rem] space-y-2 overflow-y-auto px-4 py-3">
        {messages.map((m) => (
          <li key={m.seq} data-mine={m.mine ? "" : undefined} className={m.mine ? "ml-10 text-right" : "mr-10"}>
            <span className="block text-[0.6875rem] text-sd-muted">
              {m.mine ? "You" : m.author} · {new Date(m.at).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}
            </span>
            <span className={`inline-block whitespace-pre-wrap rounded-[0.875rem] px-3 py-1.5 text-left text-[0.875rem] ${m.mine ? "bg-indigo-600 text-white" : "bg-sd-bubble text-sd-title"}`}>{m.body}</span>
          </li>
        ))}
      </ol>
      {open ? (
        <form
          className="flex gap-2 border-t border-sd-border p-3"
          onSubmit={(e) => {
            e.preventDefault();
            submit();
          }}
        >
          <label htmlFor={`chat-text-${chatId}`} className="sr-only">
            Message
          </label>
          <textarea
            id={`chat-text-${chatId}`}
            value={text}
            maxLength={maxLength}
            rows={2}
            onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey) {
                e.preventDefault();
                submit();
              }
            }}
            placeholder="Type a message"
            className="min-w-0 flex-1 resize-none rounded-md border border-sd-input px-2.5 py-1.5 text-[0.875rem]"
          />
          <button type="submit" disabled={pending || !text.trim()} className="self-end rounded-md bg-indigo-600 px-3 py-2 text-sm font-semibold text-white hover:bg-indigo-700 disabled:opacity-60">
            Send
          </button>
        </form>
      ) : null}
      {error ? (
        <p role="alert" className="px-4 pb-3 text-[0.8125rem] text-red-600">
          {error}
        </p>
      ) : null}
    </section>
  );
}
