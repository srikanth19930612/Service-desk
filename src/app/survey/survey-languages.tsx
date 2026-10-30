import Link from "next/link";
import { languageName } from "@/lib/survey-translation";

/**
 * Links to the survey in each language it has (the default first), when it has more than one.
 * `current` is null for the default texts.
 */
export function SurveyLanguages({ current, languages, href }: { current: string | null; languages: string[]; href: (code: string) => string }) {
  if (!languages.length) return null;
  const items = [{ code: "default", name: "English", on: current === null }, ...languages.map((code) => ({ code, name: languageName(code), on: current === code }))];
  return (
    <nav aria-label="Survey language" className="mb-4 flex flex-wrap justify-end gap-x-3 gap-y-1 text-xs" lang="en" dir="ltr">
      {items.map((l) =>
        l.on ? (
          <span key={l.code} aria-current="true" className="font-semibold text-slate-800">
            {l.name}
          </span>
        ) : (
          <Link key={l.code} href={href(l.code)} className="text-indigo-600 hover:underline">
            {l.name}
          </Link>
        ),
      )}
    </nav>
  );
}
