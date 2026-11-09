import { ActionForm } from "@/components/action-form";
import { ALWAYS_IN_VIEW, arrangeTabs, NAV_TABS, type NavLayout } from "@/lib/nav-tabs";

/** Position numbers and "under More" boxes for every tab, in the current order. */
export function NavTabsForm({ action, layout, submitLabel, extra }: { action: Parameters<typeof ActionForm>[0]["action"]; layout: NavLayout | null; submitLabel: string; extra?: React.ReactNode }) {
  const { main, more } = arrangeTabs(NAV_TABS, layout);
  const rows = [...main, ...more];
  return (
    <ActionForm action={action} submitLabel={submitLabel} className="space-y-2">
      <table className="text-sm">
        <thead className="text-left text-xs text-slate-500">
          <tr>
            <th className="py-1 pr-4 font-medium">Tab</th>
            <th className="py-1 pr-4 font-medium">Position</th>
            <th className="py-1 font-medium">Under More</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((t, i) => (
            <tr key={t.href}>
              <td className="py-1 pr-4">{t.label}</td>
              <td className="py-1 pr-4">
                <input type="number" min={1} max={30} name={`pos_${t.href}`} defaultValue={i + 1} aria-label={`${t.label} position`} className="w-16 rounded border border-slate-300 px-2 py-1" />
              </td>
              <td className="py-1">
                {ALWAYS_IN_VIEW.includes(t.href) ? null : <input type="checkbox" name={`more_${t.href}`} defaultChecked={more.includes(t)} aria-label={`${t.label} under More`} />}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      {extra}
    </ActionForm>
  );
}
