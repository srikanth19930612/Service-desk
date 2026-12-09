"use client";

// The Activities board, as the reference's: cards are dragged to another status, priority or
// owner (or moved with the "Move to" choice from the keyboard). A request dropped on a status
// that asks for a reason or closes it opens that status's dialog first; everything else moves at
// once and says so. Pinned columns stay in view while the others scroll.
import { Pin, PinOff, Search, X } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, useSyncExternalStore, useTransition, type DragEvent, type FormEvent, type ReactNode } from "react";
import type { GroupBy, QueueSource } from "@/lib/activity-queue";
import type { FormState } from "@/lib/form";
import { cx } from "@/components/ui";
import { CloseMessage, messageTimeoutMs } from "@/components/message-stay";
import { boardColumnAction, moveActivityCardAction } from "./actions";

export type BoardCardData = { key: string; source: QueueSource; id: string; ref: string; title: string; href: string; meta: string; color?: string | null; colorLabel?: string; fcr?: boolean };
export type BoardColumnData = { key: string; label: string; color: string | null; pinned: boolean; cards: BoardCardData[] };
/** A request status the dialog has to ask about: it closes the request, or a reason is asked. */
export type RequestStatusAsk = Record<string, { completed: boolean; asksReason: boolean }>;

const COLUMN = 288; // w-72
const GAP = 12;
const noSubscribe = () => () => {};

export function ActivityBoard({
  label,
  group,
  columns,
  ask,
  reasonRequired,
  closureCodes,
  askAcknowledgement,
  statuses,
}: {
  label: string;
  group: GroupBy;
  columns: BoardColumnData[];
  ask: RequestStatusAsk;
  reasonRequired: boolean;
  closureCodes: { value: string; label: string }[];
  askAcknowledgement: boolean;
  /** The request statuses the Status Scheduler can change to. */
  statuses: { value: string; label: string }[];
}) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [notice, setNotice] = useState<{ tone: "ok" | "error"; text: string } | null>(null);
  const [dialog, setDialog] = useState<{ card: BoardCardData; to: BoardColumnData } | null>(null);
  const [dialogState, setDialogState] = useState<FormState>(undefined);
  const movable = group !== "module";
  // True once the board can take a drop (after hydration); marked on the board for tests.
  const ready = useSyncExternalStore(noSubscribe, () => true, () => false);
  const byKey = new Map(columns.map((c) => [c.key, c]));

  useEffect(() => {
    if (!notice) return;
    // Phase 359: the person's Message duration (My account); null keeps it until they close it.
    const stay = messageTimeoutMs(6000);
    if (stay === null) return;
    const t = setTimeout(() => setNotice(null), stay);
    return () => clearTimeout(t);
  }, [notice]);

  const send = (card: BoardCardData, to: string, formData?: FormData) =>
    new Promise<FormState>((resolve) =>
      start(async () => {
        const result = await moveActivityCardAction({ source: card.source, id: card.id }, group, to, formData);
        if (result?.ok) {
          setNotice({ tone: "ok", text: result.message ?? "Updated." });
          router.refresh();
        } else if (!formData) setNotice({ tone: "error", text: result?.error ?? "The card could not be moved." });
        resolve(result);
      }),
    );

  const move = (card: BoardCardData, from: string, to: string) => {
    if (!movable || from === to || !byKey.has(to)) return;
    // A request's status move opens its status dialog, as the reference's does.
    if (group === "status" && card.source === "request" && ask[to]) {
      setDialogState(undefined);
      setDialog({ card, to: byKey.get(to)! });
      return;
    }
    void send(card, to);
  };

  const columnOp = (op: "pin" | "hide", key: string) =>
    start(async () => {
      const result = await boardColumnAction(group, op, key);
      if (result?.error) setNotice({ tone: "error", text: result.error });
      router.refresh();
    });

  const onDragStart = (card: BoardCardData, from: string) => (e: DragEvent<HTMLLIElement>) => {
    e.dataTransfer.setData("text/plain", JSON.stringify({ key: card.key, from }));
    e.dataTransfer.effectAllowed = "move";
  };
  const onDrop = (to: string) => (e: DragEvent<HTMLElement>) => {
    e.preventDefault();
    try {
      const { key, from } = JSON.parse(e.dataTransfer.getData("text/plain")) as { key: string; from: string };
      const card = byKey.get(from)?.cards.find((c) => c.key === key);
      if (card) move(card, from, to);
    } catch {
      // Not one of our cards.
    }
  };

  const submitDialog = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (!dialog) return;
    const result = await send(dialog.card, dialog.to.key, new FormData(e.currentTarget));
    if (result?.ok) setDialog(null);
    else setDialogState(result);
  };

  let pinnedAt = 0;
  return (
    <>
      {!movable ? <p className="mb-2 text-[0.8rem] text-sd-muted">Drag and drop is not possible here: cards cannot be moved across modules.</p> : null}
      <div className="mb-2 flex min-h-5 flex-wrap items-center gap-x-2">
        <p role="status" aria-live="polite" className={cx("text-[0.8667rem]", notice?.tone === "error" ? "text-red-700" : "text-green-700")}>
          {pending ? "Saving…" : (notice?.text ?? "")}
        </p>
        {notice && !pending ? <CloseMessage onClose={() => setNotice(null)} /> : null}
      </div>
      <div className="overflow-x-auto pb-2" role="group" aria-label={label} data-ready={ready ? "true" : undefined}>
        <div className="flex min-w-max gap-3">
          {columns.map((col) => {
            const left = col.pinned ? pinnedAt++ * (COLUMN + GAP) : 0;
            return (
              <section
                key={col.key}
                data-column={col.key}
                aria-label={`${col.label}: ${col.cards.length}`}
                onDragOver={movable ? (e) => e.preventDefault() : undefined}
                onDrop={movable ? onDrop(col.key) : undefined}
                className={cx("w-72 shrink-0 rounded-lg border border-slate-200 bg-slate-100", col.pinned && "sticky z-10 shadow-md")}
                style={col.pinned ? { left } : undefined}
              >
                <header className="flex items-center justify-between gap-2 px-3 py-2 text-sm font-semibold">
                  <span className="flex min-w-0 items-center gap-1.5">
                    {col.color ? <span aria-hidden className="inline-block h-2.5 w-2.5 shrink-0 rounded-sm" style={{ background: col.color }} /> : null}
                    <span className="truncate">{col.label}</span>
                  </span>
                  <span className="flex shrink-0 items-center gap-1">
                    <span className="rounded-full bg-white px-1.5 text-xs tabular-nums text-slate-600">{col.cards.length}</span>
                    <ColumnButton label={col.pinned ? `Unpin ${col.label}` : `Pin ${col.label}`} onClick={() => columnOp("pin", col.key)}>
                      {col.pinned ? <PinOff className="h-3.5 w-3.5" aria-hidden /> : <Pin className="h-3.5 w-3.5" aria-hidden />}
                    </ColumnButton>
                    {group === "owner" && col.key !== "unassigned" ? (
                      <ColumnButton label={`Remove ${col.label}`} onClick={() => columnOp("hide", col.key)}>
                        <X className="h-3.5 w-3.5" aria-hidden />
                      </ColumnButton>
                    ) : null}
                  </span>
                </header>
                <ul className="min-h-16 space-y-2 px-2 pb-2">
                  {col.cards.map((c) => (
                    <li
                      key={c.key}
                      draggable={movable}
                      onDragStart={movable ? onDragStart(c, col.key) : undefined}
                      className={cx("rounded-md border border-slate-200 bg-white p-2 text-sm shadow-sm", movable && "cursor-grab active:cursor-grabbing")}
                      style={c.color ? { boxShadow: `inset 3px 0 0 ${c.color}` } : undefined}
                      title={c.colorLabel}
                    >
                      <div className="text-xs text-slate-500">{c.ref}</div>
                      <Link href={c.href} draggable={false} className="mt-0.5 block font-medium text-indigo-700 hover:underline">
                        {c.title}
                      </Link>
                      <div className="mt-1 text-xs text-slate-500">{c.meta}</div>
                      {movable ? (
                        <select
                          aria-label={`Move ${c.title} to`}
                          value=""
                          disabled={pending}
                          onChange={(e) => move(c, col.key, e.target.value)}
                          className="mt-2 w-full rounded border border-slate-300 bg-white px-1 py-0.5 text-xs text-slate-600"
                        >
                          <option value="" disabled>
                            Move to…
                          </option>
                          {columns
                            .filter((o) => o.key !== col.key)
                            .map((o) => (
                              <option key={o.key} value={o.key}>
                                {o.label}
                              </option>
                            ))}
                        </select>
                      ) : null}
                    </li>
                  ))}
                  {!col.cards.length ? <li className="rounded-md border border-dashed border-slate-300 p-3 text-center text-xs text-slate-400">{movable ? "Drag and drop here" : "None"}</li> : null}
                </ul>
              </section>
            );
          })}
        </div>
      </div>
      {dialog ? (
        <StatusDialog
          title={`Status - ${dialog.to.label}`}
          completed={Boolean(ask[dialog.to.key]?.completed)}
          asksReason={Boolean(ask[dialog.to.key]?.asksReason)}
          reasonRequired={reasonRequired}
          closureCodes={closureCodes}
          askAcknowledgement={askAcknowledgement}
          fcr={dialog.card.fcr ?? true}
          statuses={statuses}
          state={dialogState}
          pending={pending}
          onSubmit={submitDialog}
          onCancel={() => setDialog(null)}
        />
      ) : null}
    </>
  );
}

function ColumnButton({ label, onClick, children }: { label: string; onClick: () => void; children: ReactNode }) {
  return (
    <button type="button" aria-label={label} title={label} onClick={onClick} className="inline-flex h-6 w-6 items-center justify-center rounded text-slate-500 hover:bg-white hover:text-slate-800">
      {children}
    </button>
  );
}

const field = "mt-1 w-full rounded border border-sd-input bg-white px-2 py-1 text-[0.8667rem]";

/** The request's status dialog: the reason when one is asked (else free Comments), and the closure details when it closes. */
function StatusDialog({
  title,
  completed,
  asksReason,
  reasonRequired,
  closureCodes,
  askAcknowledgement,
  fcr,
  statuses,
  state,
  pending,
  onSubmit,
  onCancel,
}: {
  title: string;
  completed: boolean;
  asksReason: boolean;
  reasonRequired: boolean;
  closureCodes: { value: string; label: string }[];
  askAcknowledgement: boolean;
  fcr: boolean;
  statuses: { value: string; label: string }[];
  state: FormState;
  pending: boolean;
  onSubmit: (e: FormEvent<HTMLFormElement>) => void;
  onCancel: () => void;
}) {
  const first = useRef<HTMLElement | null>(null);
  useEffect(() => {
    first.current?.focus();
    const esc = (e: KeyboardEvent) => e.key === "Escape" && onCancel();
    document.addEventListener("keydown", esc);
    return () => document.removeEventListener("keydown", esc);
  }, [onCancel]);
  const errors = [state?.error, ...Object.values(state?.fieldErrors ?? {}).flat()].filter(Boolean) as string[];
  return (
    // The overlay scrolls: a tall dialog (closing, with its comments) keeps its buttons in reach on short screens.
    <div className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-black/30 p-4 pt-24">
      <div role="dialog" aria-modal="true" aria-labelledby="status-dialog-title" className="w-full max-w-lg rounded-lg bg-white shadow-xl">
        <h2 id="status-dialog-title" className="border-b border-sd-border px-4 py-3 text-[0.9333rem] font-semibold">
          {title}
        </h2>
        <form onSubmit={onSubmit} className="space-y-3 px-4 py-3">
          {completed ? (
            <>
              <p className="text-[0.8rem] font-semibold text-sd-muted">Closure info</p>
              <input type="hidden" name="fcrAsked" value="1" />
              <label className="flex items-center gap-2 text-[0.8667rem] text-slate-700">
                <input type="checkbox" name="firstCallResolved" defaultChecked={fcr} /> First Call Resolution (FCR)
              </label>
              <label className="block text-[0.8rem] text-sd-muted">
                Resolution (when the request has none yet)
                <textarea name="resolution" rows={2} maxLength={20000} className={field} />
              </label>
              <label className="block text-[0.8rem] text-sd-muted">
                Closure code
                <select name="closureCodeId" defaultValue="" className={field} ref={(el) => void (first.current ??= el)}>
                  <option value="">— None —</option>
                  {closureCodes.map((c) => (
                    <option key={c.value} value={c.value}>
                      {c.label}
                    </option>
                  ))}
                </select>
              </label>
              <label className="block text-[0.8rem] text-sd-muted">
                Closure comments
                <textarea name="closureComments" rows={2} maxLength={5000} className={field} />
              </label>
              {askAcknowledgement ? (
                <label className="flex items-center gap-2 text-[0.8667rem] text-slate-700">
                  <input type="checkbox" name="acknowledged" /> The requester accepted the fix
                </label>
              ) : null}
            </>
          ) : null}
          {/* The reason the request settings ask for, or (Phase 269) the reference's free Comments. */}
          <label className="block text-[0.8rem] text-sd-muted">
            {asksReason ? `Reason${reasonRequired ? " *" : ""}` : "Comments"}
            <textarea name="reason" rows={2} maxLength={500} className={field} ref={(el) => void (first.current ??= el)} />
          </label>
          <fieldset className="space-y-1.5 rounded border border-sd-border p-2">
            <legend className="px-1 text-[0.8rem] text-sd-muted">Status Scheduler</legend>
            <label className="flex items-center gap-2 text-[0.8667rem] text-slate-700">
              <input type="checkbox" name="scheduleOn" /> Schedule status change
            </label>
            <div className="grid grid-cols-2 gap-2">
              <label className="block text-[0.8rem] text-sd-muted">
                To
                <select name="scheduleStatusId" defaultValue="" className={field}>
                  <option value="">-- Select To --</option>
                  {statuses.map((s) => (
                    <option key={s.value} value={s.value}>
                      {s.label}
                    </option>
                  ))}
                </select>
              </label>
              <label className="block text-[0.8rem] text-sd-muted">
                On
                <input type="datetime-local" name="scheduleAt" className={field} />
              </label>
            </div>
          </fieldset>
          {errors.length ? (
            <ul role="alert" className="space-y-0.5 text-[0.8rem] text-red-700">
              {errors.map((e, i) => (
                <li key={i}>{e}</li>
              ))}
            </ul>
          ) : null}
          <div className="flex gap-2 pt-1">
            <button disabled={pending} className="rounded bg-indigo-600 px-3 py-1 text-[0.8667rem] text-white hover:bg-indigo-700 disabled:opacity-60">
              {pending ? "Updating…" : "Update"}
            </button>
            <button type="button" onClick={onCancel} className="rounded border border-sd-input px-3 py-1 text-[0.8667rem] hover:bg-slate-50">
              Cancel
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

/** Narrows a Manage panel's rows to the names typed. */
export function ColumnSearch({ label }: { label: string }) {
  return (
    <label className="relative mb-2 block">
      <Search className="pointer-events-none absolute left-2 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-sd-muted" aria-hidden />
      <input
        type="search"
        aria-label={label}
        placeholder={label}
        onChange={(e) => {
          const q = e.target.value.trim().toLocaleLowerCase();
          const form = e.target.closest("form");
          for (const tr of form?.querySelectorAll<HTMLTableRowElement>("tr[data-row]") ?? []) tr.hidden = Boolean(q) && !(tr.textContent ?? "").toLocaleLowerCase().includes(q);
        }}
        className="h-[1.8667rem] w-full rounded border border-sd-input bg-white pl-7 pr-2 text-[0.8667rem]"
      />
    </label>
  );
}
