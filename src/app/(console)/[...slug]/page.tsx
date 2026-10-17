import Link from "next/link";
import { notFound } from "next/navigation";

// Placeholder for modules that are planned but not built yet (see docs/SPEC.md).
const PLANNED: Record<string, { title: string; stage: string }> = {
  solutions: { title: "Solutions", stage: "Stage 3" },
  problems: { title: "Problems", stage: "Stage 4" },
  changes: { title: "Changes", stage: "Stage 4" },
  assets: { title: "Assets", stage: "Stage 5" },
  reports: { title: "Reports", stage: "Stage 6" },
};

export default async function PlannedModule({ params }: PageProps<"/[...slug]">) {
  const { slug } = await params;
  const planned = PLANNED[slug[0]];
  if (!planned) notFound();
  return (
    <div className="rounded-xl border border-dashed border-slate-300 bg-white p-10 text-center">
      <h1 className="text-xl font-semibold">{planned.title}</h1>
      <p className="mt-2 text-slate-600">This module is planned for {planned.stage}.</p>
      <Link href="/" className="mt-4 inline-block text-indigo-700 underline">
        Back to home
      </Link>
    </div>
  );
}
