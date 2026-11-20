"use client";

// Phase 243: the History tab's period (the reference's All, Today, Last 7 days, Last 30 days, This month,
// Last month and Custom range). A choice applies at once; Custom range shows its two days first. Labels
// point at their controls (not wrapped round them), so the names stay "Period", "From" and "To".
import { useState } from "react";

export function HistoryPeriod({ range, from, to, ranges }: { range: string; from: string; to: string; ranges: { value: string; label: string }[] }) {
  const [chosen, setChosen] = useState(range);
  const input = "h-[2rem] rounded border border-sd-input bg-white px-2 text-[0.8125rem]";
  const label = "text-[0.8125rem] text-sd-muted";
  return (
    <>
      <label htmlFor="history-range" className={label}>
        Period
      </label>
      <select
        id="history-range"
        name="hrange"
        value={chosen}
        onChange={(e) => {
          setChosen(e.target.value);
          if (e.target.value !== "custom") e.target.form?.requestSubmit();
        }}
        className={input}
      >
        {ranges.map((r) => (
          <option key={r.value} value={r.value}>
            {r.label}
          </option>
        ))}
      </select>
      {chosen === "custom" ? (
        <>
          <label htmlFor="history-from" className={label}>
            From
          </label>
          <input id="history-from" type="date" name="hfrom" defaultValue={from} className={input} />
          <label htmlFor="history-to" className={label}>
            To
          </label>
          <input id="history-to" type="date" name="hto" defaultValue={to} className={input} />
          <button type="submit" className="h-[2rem] rounded border border-sd-border bg-white px-3 text-[0.8125rem] font-medium text-sd-text hover:bg-slate-50">
            Apply period
          </button>
        </>
      ) : null}
    </>
  );
}
