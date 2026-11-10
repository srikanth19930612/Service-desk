import type { ReactNode } from "react";
import { ActionForm } from "@/components/action-form";
import { SortableTable } from "@/components/sortable-table";
import { customProperty } from "@/lib/custom-property";
import type { FormState } from "@/lib/form";
import { DETAIL_BLOCKS, LOCKED_TABS, PANE_BLOCKS, PANEL_PROPERTIES, REQUEST_TABS, type RequestLayout, MAX_PANEL_PROPERTIES } from "@/lib/request-layout";

const TAB_LABEL = Object.fromEntries(REQUEST_TABS) as Record<string, string>;
const DETAIL_LABEL = Object.fromEntries(DETAIL_BLOCKS) as Record<string, string>;
const PANE_LABEL = Object.fromEntries(PANE_BLOCKS) as Record<string, string>;
const PROPERTY_LABEL = Object.fromEntries(PANEL_PROPERTIES) as Record<string, string>;

function OrderInput({ name, value, label }: { name: string; value: number; label: string }) {
  return <input type="number" name={name} min={1} defaultValue={value} aria-label={label} data-order className="h-8 w-20 rounded border border-sd-input px-2 text-[0.8667rem]" />;
}

/**
 * The request details page layout, put in order by dragging (or order numbers, smaller first)
 * with "Under More" boxes: the tabs (Conversations and Details stay first and in view), the
 * Details tab's blocks and the side panel. `children` adds fields (such as Setup's
 * personal-layout switch).
 */
export function RequestLayoutForm({
  layout,
  action,
  submitLabel,
  customFields = [],
  children,
}: {
  layout: RequestLayout;
  action: (state: FormState, formData: FormData) => Promise<FormState>;
  submitLabel: string;
  /** Additional fields the panel may show as properties. */
  customFields?: { key: string; label: string }[];
  children?: ReactNode;
}) {
  const propertyLabel: Record<string, string> = { ...PROPERTY_LABEL, ...Object.fromEntries(customFields.map((f) => [customProperty(f.key), f.label])) };
  const offered: string[] = [...PANEL_PROPERTIES.map(([k]) => k), ...customFields.map((f) => customProperty(f.key))];
  // Shown first, in order (a stored field no longer offered is left out), then the rest.
  const propertyRows = [...layout.properties.filter((k) => offered.includes(k)), ...offered.filter((k) => !(layout.properties as string[]).includes(k))];
  return (
    <ActionForm action={action} submitLabel={submitLabel} className="space-y-6">
      <section className="space-y-2">
        <h2 className="font-semibold">Tabs</h2>
        <p className="text-sm text-slate-600">
          Drag a tab by its handle, or use the arrow keys on it; the order numbers can be typed too (smaller first, equal numbers keep their current order). Tabs under
          More are listed in one menu after the others.
        </p>
        <SortableTable
          head={["Tab", "Order", "Under More"]}
          rows={layout.tabs.map((k, i) => ({
            key: k,
            label: TAB_LABEL[k],
            locked: LOCKED_TABS.includes(k),
            cells: [
              TAB_LABEL[k],
              LOCKED_TABS.includes(k) ? <span className="text-xs text-slate-500">Always first</span> : <OrderInput name={`tab_${k}`} value={i + 1} label={`Order of ${TAB_LABEL[k]}`} />,
              LOCKED_TABS.includes(k) ? null : (
                <input type="checkbox" name={`more_${k}`} defaultChecked={layout.more.includes(k)} aria-label={`${TAB_LABEL[k]} under More`} className="h-4 w-4 accent-indigo-600" />
              ),
            ],
          }))}
        />
      </section>
      <section className="space-y-2">
        <h2 className="font-semibold">Details tab</h2>
        <SortableTable
          head={["Block", "Order"]}
          rows={layout.details.map((k, i) => ({ key: k, label: DETAIL_LABEL[k], cells: [DETAIL_LABEL[k], <OrderInput key="detail" name={`detail_${k}`} value={i + 1} label={`Order of ${DETAIL_LABEL[k]}`} />] }))}
        />
      </section>
      <section className="space-y-2">
        <h2 className="font-semibold">Side panel</h2>
        <p className="text-sm text-slate-600">Associations right after Properties share its card.</p>
        <SortableTable
          head={["Panel", "Order"]}
          rows={layout.pane.map((k, i) => ({ key: k, label: PANE_LABEL[k], cells: [PANE_LABEL[k], <OrderInput key="pane" name={`pane_${k}`} value={i + 1} label={`Order of ${PANE_LABEL[k]}`} />] }))}
        />
      </section>
      <section className="space-y-2">
        <h2 className="font-semibold">Properties</h2>
        <p className="text-sm text-slate-600">
          The fields in the panel&apos;s Properties card, additional fields included: ticked ones show (at most {MAX_PANEL_PROPERTIES}), in this order. Status, Priority, Technician and Group stay editable wherever they are put;
          Paused since, Resolved and Closed show only when they apply.
        </p>
        <SortableTable
          head={["Property", "Show", "Place"]}
          rows={propertyRows.map((k, i) => ({
            key: k,
            label: `the ${propertyLabel[k]} property`,
            cells: [
              propertyLabel[k],
              <input key="show" type="checkbox" name={`propshow_${k}`} defaultChecked={(layout.properties as string[]).includes(k)} aria-label={`Show ${propertyLabel[k]} in the panel`} className="h-4 w-4 accent-indigo-600" />,
              <input key="place" type="number" name={`prop_${k}`} min={1} defaultValue={i + 1} aria-label={`Panel place of ${propertyLabel[k]}`} data-order className="h-8 w-20 rounded border border-sd-input px-2 text-[0.8667rem]" />,
            ],
          }))}
        />
      </section>
      {children}
    </ActionForm>
  );
}
