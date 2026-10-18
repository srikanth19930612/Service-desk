import Link from "next/link";
import { ActionForm, ConfirmButton } from "@/components/action-form";
import { PageHeader } from "@/components/ui";
import { requireUser } from "@/lib/auth/session";
import { parseLayout, WIDGETS } from "@/lib/dashboard-layout";
import { db } from "@/lib/db";
import { resetDashboardAction, saveDashboardAction } from "./actions";

export default async function CustomiseDashboardPage() {
  const user = await requireUser();
  const row = await db.user.findUnique({ where: { id: user.id }, select: { dashboardLayout: true } });
  const layout = parseLayout(row?.dashboardLayout);
  const position = (key: string) => layout.findIndex((l) => l.key === key);
  // Shown widgets first, in their order, then the others.
  const ordered = [...WIDGETS].sort((a, b) => {
    const pa = position(a.key);
    const pb = position(b.key);
    return (pa < 0 ? 1000 : pa) - (pb < 0 ? 1000 : pb);
  });
  return (
    <div className="max-w-3xl space-y-4">
      <Link href="/" className="text-sm text-indigo-700 hover:underline">
        ← Home
      </Link>
      <PageHeader
        title="Customise your dashboard"
        description="Choose the widgets on your Home page, their order and their width. Only you see this layout; every widget counts only what you may see."
        actions={<ConfirmButton action={resetDashboardAction} label="Back to the standard layout" variant="ghost" confirm="Use the standard layout again?" />}
      />
      <ActionForm action={saveDashboardAction} submitLabel="Save dashboard" className="space-y-3">
        <ul className="divide-y divide-slate-100 rounded-lg border border-slate-200 bg-white">
          {ordered.map((w, i) => {
            const at = position(w.key);
            const current = at >= 0 ? layout[at] : null;
            return (
              <li key={w.key} className="grid gap-2 px-4 py-3 text-sm sm:grid-cols-[1fr_auto_auto] sm:items-center">
                <label className="flex items-start gap-2">
                  <input type="checkbox" name={`show_${w.key}`} defaultChecked={Boolean(current)} className="mt-1" />
                  <span>
                    <span className="font-medium">{w.label}</span>
                    <span className="block text-xs text-slate-500">{w.description}</span>
                  </span>
                </label>
                <label className="flex items-center gap-1 text-xs text-slate-600">
                  Order
                  <input name={`order_${w.key}`} type="number" min={1} max={99} defaultValue={i + 1} aria-label={`Order of ${w.label}`} className="w-16 rounded border border-slate-300 px-2 py-1" />
                </label>
                <label className="flex items-center gap-1 text-xs text-slate-600">
                  Width
                  <select name={`size_${w.key}`} defaultValue={current?.size ?? w.size} aria-label={`Width of ${w.label}`} className="rounded border border-slate-300 bg-white px-2 py-1">
                    <option value="half">Half</option>
                    <option value="full">Full</option>
                  </select>
                </label>
              </li>
            );
          })}
        </ul>
      </ActionForm>
    </div>
  );
}
