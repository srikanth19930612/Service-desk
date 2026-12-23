"use client";

// Phase 409: what a status move on the request board may have to give. A card's "Move" button
// sends the move at once, as before, unless the chosen status completes the request or the request
// settings ask for a reason on it: then the status dialog opens first (reason or comments, and for
// a completing status the closure details), and its form sends the move with them. The server
// decides either way: a move sent without the dialog is refused where something is required.
import { createContext, use, useCallback, useEffect, useRef, useState, useTransition, type FormEvent, type MouseEvent, type ReactNode } from "react";
import type { FormState } from "@/lib/form";
import type { BoardMoveConfig } from "@/lib/requests/board";
import { moveBoardCardAction } from "./actions";

type Move = {
  id: string;
  label: string;
  to: { value: string; label: string };
  fcr: boolean;
  /** Puts the card's "Move … to" choice back to none, once the dialog is done with it. */
  undo: () => void;
};

/** Opens the dialog for a move that needs it; false when the move can be sent as it is. */
const AskContext = createContext<((move: Move) => boolean) | null>(null);

/** Wraps the board grouped by status: holds what each status asks and shows the dialog. */
export function BoardStatusMoves({ config, children }: { config: BoardMoveConfig; children: ReactNode }) {
  const [dialog, setDialog] = useState<Move | null>(null);
  const [state, setState] = useState<FormState>(undefined);
  const [said, setSaid] = useState("");
  const [pending, start] = useTransition();
  const { ask } = config;
  const open = useCallback(
    (move: Move) => {
      const asked = ask[move.to.value];
      if (!asked || (!asked.completed && !asked.asksReason)) return false;
      setState(undefined);
      setDialog(move);
      return true;
    },
    [ask],
  );
  // The card's own choice goes back to "Move to…" with the dialog: left on a status, it would read
  // as a move still waiting to be sent.
  const done = (move: Move) => {
    move.undo();
    setDialog(null);
  };
  const submit = (e: FormEvent<HTMLFormElement>, move: Move) => {
    e.preventDefault();
    const data = new FormData(e.currentTarget);
    start(async () => {
      const result = await moveBoardCardAction(undefined, data);
      if (result?.ok) {
        done(move);
        setSaid(result.message ?? "Updated.");
      } else setState(result);
    });
  };
  const asked = dialog ? ask[dialog.to.value] : undefined;
  return (
    <AskContext value={open}>
      {children}
      <p role="status" aria-live="polite" className="sr-only">
        {said}
      </p>
      {dialog ? (
        <StatusDialog
          move={dialog}
          completed={Boolean(asked?.completed)}
          asksReason={Boolean(asked?.asksReason)}
          reasonRequired={config.reasonRequired}
          closureCodes={config.closureCodes}
          askAcknowledgement={config.askAcknowledgement}
          state={state}
          pending={pending}
          onSubmit={(e) => submit(e, dialog)}
          // Not while the move is on its way: its answer would land in the next card's dialog.
          onCancel={() => {
            if (!pending) done(dialog);
          }}
        />
      ) : null}
    </AskContext>
  );
}

/**
 * A card's "Move" button, inside the card's move form beside its "Move … to" choice (named
 * `value`). It lets the form send the move unless the chosen status needs the dialog first.
 */
export function BoardMoveButton({ id, label, fcr, className }: { id: string; label: string; fcr: boolean; className?: string }) {
  const open = use(AskContext);
  const onClick = (e: MouseEvent<HTMLButtonElement>) => {
    const select = e.currentTarget.form?.elements.namedItem("value");
    if (!open || !(select instanceof HTMLSelectElement) || !select.value) return;
    const to = { value: select.value, label: select.selectedOptions[0]?.textContent?.trim() || "the new status" };
    const undo = () => {
      if (select.isConnected) select.value = "";
    };
    if (open({ id, label, to, fcr, undo })) e.preventDefault();
  };
  return (
    <button onClick={onClick} className={className}>
      Move
    </button>
  );
}

const field = "mt-1 w-full rounded border border-sd-input bg-white px-2 py-1 text-[0.8667rem]";

/** The status dialog of a board move: the reason when one is asked (else free comments), and the closure details when the status completes the request. */
function StatusDialog({
  move,
  completed,
  asksReason,
  reasonRequired,
  closureCodes,
  askAcknowledgement,
  state,
  pending,
  onSubmit,
  onCancel,
}: {
  move: Move;
  completed: boolean;
  asksReason: boolean;
  reasonRequired: boolean;
  closureCodes: { value: string; label: string }[];
  askAcknowledgement: boolean;
  state: FormState;
  pending: boolean;
  onSubmit: (e: FormEvent<HTMLFormElement>) => void;
  onCancel: () => void;
}) {
  const first = useRef<HTMLElement | null>(null);
  // The newest "cancel", so the effect below runs once for the dialog and not on each drawing of it.
  const cancel = useRef(onCancel);
  useEffect(() => {
    cancel.current = onCancel;
  }, [onCancel]);
  useEffect(() => {
    // Back to where the person was when the dialog goes.
    const before = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    first.current?.focus();
    const esc = (e: KeyboardEvent) => e.key === "Escape" && cancel.current();
    document.addEventListener("keydown", esc);
    return () => {
      document.removeEventListener("keydown", esc);
      if (before?.isConnected) before.focus();
    };
  }, []);
  const errors = [state?.error, ...Object.values(state?.fieldErrors ?? {}).flat()].filter(Boolean) as string[];
  return (
    // The overlay scrolls: a tall dialog (closing, with its comments) keeps its buttons in reach on short screens.
    <div className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-black/30 p-4 pt-24">
      <div role="dialog" aria-modal="true" aria-labelledby="board-move-title" className="w-full max-w-lg rounded-lg bg-white shadow-xl">
        <h2 id="board-move-title" className="border-b border-sd-border px-4 py-3 text-[0.9333rem] font-semibold">
          Move {move.label} to {move.to.label}
        </h2>
        <form onSubmit={onSubmit} className="space-y-3 px-4 py-3">
          <input type="hidden" name="id" value={move.id} />
          <input type="hidden" name="by" value="status" />
          <input type="hidden" name="value" value={move.to.value} />
          {completed ? (
            <>
              <p className="text-[0.8rem] font-semibold text-sd-muted">Closure info</p>
              <input type="hidden" name="fcrAsked" value="1" />
              <label className="flex items-center gap-2 text-[0.8667rem] text-slate-700">
                <input type="checkbox" name="firstCallResolved" defaultChecked={move.fcr} /> First Call Resolution (FCR)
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
          <label className="block text-[0.8rem] text-sd-muted">
            {asksReason ? `Reason${reasonRequired ? " *" : ""}` : "Comments"}
            <textarea name="reason" rows={2} maxLength={500} aria-required={asksReason && reasonRequired} className={field} ref={(el) => void (first.current ??= el)} />
          </label>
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
            <button type="button" onClick={onCancel} disabled={pending} className="rounded border border-sd-input px-3 py-1 text-[0.8667rem] hover:bg-slate-50 disabled:opacity-60">
              Cancel
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
