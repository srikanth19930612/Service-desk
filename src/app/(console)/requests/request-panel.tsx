"use client";

// Phase 436, a component of its own since Phase 437: one request in the panel at the side, wherever it
// was opened from (the request list, a dashboard, Home, the pop-up behind a number).
import { Mail, Pencil, StickyNote, UserPlus } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState, useTransition } from "react";
import { SlideHead, SlideOver, SlideSkeleton, slideTool } from "@/components/slide-over";
import { pickUp } from "./[number]/actions";
import { peekRequestAction, type Peek } from "./request-peek-action";

export function RequestPanel({ number, numbers, onShow, onClose, onChanged }: { number: number; numbers: number[]; onShow: (number: number) => void; onClose: () => void; /** After a change made in the panel. */ onChanged?: () => void }) {
  // The answer keeps the number it is for, so only the request on show is drawn however the answers come in.
  const [got, setGot] = useState<{ number: number; peek: Peek | null } | null>(null);
  const [error, setError] = useState<{ number: number; text: string } | null>(null);
  const [turn, setTurn] = useState(0);
  const [pending, start] = useTransition();
  const router = useRouter();

  useEffect(() => {
    let on = true;
    void peekRequestAction(number).then((peek) => {
      if (on) setGot({ number, peek });
    });
    return () => {
      on = false;
    };
  }, [number, turn]);

  // undefined while loading, null when the request is not theirs to see.
  const peek = got?.number === number ? got.peek : undefined;
  const at = numbers.indexOf(number);
  const previous = at > 0 ? numbers[at - 1] : null;
  const next = at >= 0 && at < numbers.length - 1 ? numbers[at + 1] : null;

  const take = () => {
    if (!peek) return;
    const { id } = peek;
    start(async () => {
      const r = await pickUp(id);
      setError(r?.error ? { number, text: r.error } : null);
      setTurn((t) => t + 1);
      onChanged?.();
      router.refresh();
    });
  };

  return (
    <SlideOver
      noun="request"
      at={at}
      of={numbers.length}
      onPrevious={previous === null ? undefined : () => onShow(previous)}
      onNext={next === null ? undefined : () => onShow(next)}
      onClose={onClose}
      href={`/requests/${number}`}
      busy={peek === undefined}
    >
      {peek === undefined ? (
        <SlideSkeleton noun="request" />
      ) : peek === null ? (
        <p id="peek-title" className="p-10 text-center text-[0.8667rem] text-sd-muted">
          That request is not available.
        </p>
      ) : (
        <>
          <SlideHead kicker={peek.ref} title={peek.subject}>
            <div className="mt-3 flex flex-wrap gap-2 pb-4">
              {peek.pickUp ? (
                <button type="button" onClick={take} disabled={pending} className="inline-flex h-8 items-center gap-1.5 rounded-md bg-indigo-600 px-3 text-[0.8125rem] font-semibold text-white transition-colors hover:bg-indigo-700 disabled:opacity-60">
                  <UserPlus className="h-3.5 w-3.5" aria-hidden />
                  Pick up
                </button>
              ) : null}
              <Link href={`/requests/${number}?compose=reply#composer`} className={slideTool}>
                <Mail className="h-3.5 w-3.5" aria-hidden />
                Reply
              </Link>
              <Link href={`/requests/${number}?compose=note#composer`} className={slideTool}>
                <StickyNote className="h-3.5 w-3.5" aria-hidden />
                Add note
              </Link>
              <Link href={`/requests/${number}/edit`} className={slideTool}>
                <Pencil className="h-3.5 w-3.5" aria-hidden />
                Edit
              </Link>
            </div>
            {error?.number === number ? (
              <p role="alert" className="mb-3 rounded-md bg-red-50 px-3 py-2 text-[0.8125rem] text-red-800">
                {error.text}
              </p>
            ) : null}
          </SlideHead>
          <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain border-t border-sd-border">{peek.body}</div>
        </>
      )}
    </SlideOver>
  );
}
