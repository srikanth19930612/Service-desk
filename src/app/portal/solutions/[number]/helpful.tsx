"use client";

import { useActionState } from "react";
import { rateArticle } from "../../actions";

export function HelpfulButtons({ solutionId, current }: { solutionId: string; current: boolean | null }) {
  const [state, action, pending] = useActionState(rateArticle.bind(null, solutionId), undefined);
  const vote = state?.ok ? state.message === "yes" : current;
  return (
    <form action={action} className="flex flex-wrap items-center gap-3 text-sm">
      <span className="text-slate-700">Was this helpful?</span>
      {(["yes", "no"] as const).map((v) => (
        <button
          key={v}
          name="helpful"
          value={v}
          disabled={pending}
          aria-pressed={vote === (v === "yes")}
          className={`rounded-md border px-3 py-1 ${vote === (v === "yes") ? "border-indigo-500 bg-indigo-50 text-indigo-700" : "border-slate-300 bg-white hover:bg-slate-50"}`}
        >
          {v === "yes" ? "Yes" : "No"}
        </button>
      ))}
      {state?.ok ? <span className="text-green-700">Thanks for the feedback.</span> : null}
    </form>
  );
}
