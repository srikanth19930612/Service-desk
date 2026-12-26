import Link from "next/link";
import type { ReactNode } from "react";
import { Card } from "@/components/ui";
import type { WorkWithPerson } from "@/lib/users/work-with-person";

/**
 * Phase 300: the open work still assigned to or waiting on a person, and the setup that still names
 * them, on their page in Setup > Users. Highlighted once they are switched off, when automation
 * skips them (Phases 298–299) and the work has to be handed on by hand.
 */
export function WorkWithPersonPanel({ work, active, children }: { work: WorkWithPerson; active: boolean; /** Phase 443: the form that moves their approvals. */ children?: ReactNode }) {
  const empty = !work.open.length && !work.namedIn.length;
  if (empty && active) return null;
  return (
    <Card role="region" aria-label="Still with this person" className="mt-8 max-w-3xl p-4">
      <h2 className="mb-1 text-sm font-semibold">Still with this person</h2>
      {empty ? (
        <p className="text-[0.8125rem] text-slate-600">Nothing is still with them.</p>
      ) : (
        <>
          <p className={`mb-3 text-[0.8125rem] ${active ? "text-slate-600" : "rounded-md border border-amber-300 bg-amber-50 px-3 py-2 text-amber-900"}`}>
            {active
              ? "Open work assigned to them, and the setup that names them."
              : "They are switched off: automation no longer assigns them work or asks them to approve, but what is listed here stays with them until it is handed on or changed."}
          </p>
          {work.open.length ? (
            <ul className="mb-3 space-y-1 text-[0.8125rem]">
              {work.open.map((w) => (
                <li key={w.key} data-work={w.key}>
                  {w.items?.length ? (
                    // Phase 308: each record linked (purchase orders have no list for one approver); Phase 314:
                    // tasks and approvals too, the first LISTED_AT_MOST of them.
                    <>
                      <span>
                        {w.label}: {w.count}
                      </span>
                      <span className="text-slate-600"> — </span>
                      {w.items.map((i, k) => (
                        <span key={`${k}-${i.href}`}>
                          {k ? ", " : null}
                          <Link href={i.href} className="text-indigo-700 hover:underline">
                            {i.name}
                          </Link>
                        </span>
                      ))}
                      {w.count > w.items.length ? <span className="text-slate-600"> and {w.count - w.items.length} more</span> : null}
                    </>
                  ) : w.href ? (
                    <Link href={w.href} className="text-indigo-700 hover:underline">
                      {w.label}: {w.count}
                    </Link>
                  ) : (
                    <span>
                      {w.label}: {w.count}
                    </span>
                  )}
                </li>
              ))}
            </ul>
          ) : null}
          {work.namedIn.length ? (
            <div className="space-y-2 text-[0.8125rem]">
              <div className="font-medium text-slate-700">Named in setup</div>
              {work.namedIn.map((n) => (
                <div key={n.key} data-named={n.key}>
                  <span className="text-slate-600">{n.label}: </span>
                  {n.items.map((i, k) => (
                    <span key={i.href}>
                      {k ? ", " : null}
                      <Link href={i.href} className="text-indigo-700 hover:underline">
                        {i.name}
                      </Link>
                    </span>
                  ))}
                </div>
              ))}
            </div>
          ) : null}
        </>
      )}
      {children}
    </Card>
  );
}
