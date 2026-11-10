"use client";

import { useActionState } from "react";
import { Check } from "lucide-react";
import { cx, groupItem } from "@/components/ui";
import { rateArticle } from "../../actions";

/**
 * "Was this helpful?" with Yes and No joined like a record's action group; the chosen one stays
 * pressed, with a tick. The totals beside them follow each vote.
 */
export function HelpfulButtons({ solutionId, current, totals }: { solutionId: string; current: boolean | null; totals: { yes: number; no: number } }) {
  const [state, action, pending] = useActionState(rateArticle.bind(null, solutionId), undefined);
  const vote = state?.ok ? state.message === "yes" : current;
  const yes = state?.yes ?? totals.yes;
  const votes = yes + (state?.no ?? totals.no);
  return (
    <form action={action} className="flex flex-wrap items-center gap-3 text-[0.8667rem]">
      <span className="text-sd-text">Was this helpful?</span>
      <div role="group" aria-label="Was this helpful?" className="inline-flex items-stretch divide-x divide-sd-input rounded border border-sd-input bg-white">
        {(["yes", "no"] as const).map((v) => {
          const chosen = vote === (v === "yes");
          return (
            <button
              key={v}
              name="helpful"
              value={v}
              disabled={pending}
              aria-pressed={chosen}
              className={cx(groupItem, "aria-pressed:font-semibold aria-pressed:text-indigo-700 aria-pressed:shadow-[inset_0_-0.1333rem_0_var(--color-indigo-600)] disabled:opacity-60")}
            >
              {chosen ? <Check className="h-3.5 w-3.5" aria-hidden /> : null}
              {v === "yes" ? "Yes" : "No"}
            </button>
          );
        })}
      </div>
      {votes ? (
        <span className="text-sd-muted">
          <span className="tabular-nums">{yes}</span> of <span className="tabular-nums">{votes}</span> found it helpful
        </span>
      ) : null}
      {state?.ok ? (
        <span role="status" className="text-green-700">
          Thanks for the feedback.
        </span>
      ) : null}
      {state?.error ? (
        <span role="alert" className="text-red-700">
          {state.error}
        </span>
      ) : null}
    </form>
  );
}
