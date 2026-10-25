import type { ReactNode } from "react";
import { ActionForm } from "@/components/action-form";
import { Table, Td } from "@/components/ui";
import type { FormState } from "@/lib/form";
import { DETAIL_BLOCKS, LOCKED_TABS, PANE_BLOCKS, REQUEST_TABS, type RequestLayout } from "@/lib/request-layout";

const TAB_LABEL = Object.fromEntries(REQUEST_TABS) as Record<string, string>;
const DETAIL_LABEL = Object.fromEntries(DETAIL_BLOCKS) as Record<string, string>;
const PANE_LABEL = Object.fromEntries(PANE_BLOCKS) as Record<string, string>;

function OrderInput({ name, value, label }: { name: string; value: number; label: string }) {
  return <input type="number" name={name} min={1} defaultValue={value} aria-label={label} className="h-8 w-20 rounded border border-sd-input px-2 text-[0.8667rem]" />;
}

/**
 * The request details page layout as order numbers (smaller first) and "Under More" boxes: the
 * tabs (Conversations and Details stay first and in view), the Details tab's blocks and the
 * side panel. `children` adds fields (such as Setup's personal-layout switch).
 */
export function RequestLayoutForm({ layout, action, submitLabel, children }: { layout: RequestLayout; action: (state: FormState, formData: FormData) => Promise<FormState>; submitLabel: string; children?: ReactNode }) {
  return (
    <ActionForm action={action} submitLabel={submitLabel} className="space-y-6">
      <section className="space-y-2">
        <h2 className="font-semibold">Tabs</h2>
        <p className="text-sm text-slate-600">Smaller numbers come first; equal numbers keep their current order. Tabs under More are listed in one menu after the others.</p>
        <Table head={["Tab", "Order", "Under More"]}>
          {layout.tabs.map((k, i) => (
            <tr key={k}>
              <Td>{TAB_LABEL[k]}</Td>
              <Td>{LOCKED_TABS.includes(k) ? <span className="text-xs text-slate-500">Always first</span> : <OrderInput name={`tab_${k}`} value={i + 1} label={`Order of ${TAB_LABEL[k]}`} />}</Td>
              <Td>
                {LOCKED_TABS.includes(k) ? null : (
                  <input type="checkbox" name={`more_${k}`} defaultChecked={layout.more.includes(k)} aria-label={`${TAB_LABEL[k]} under More`} className="h-4 w-4 accent-indigo-600" />
                )}
              </Td>
            </tr>
          ))}
        </Table>
      </section>
      <section className="space-y-2">
        <h2 className="font-semibold">Details tab</h2>
        <Table head={["Block", "Order"]}>
          {layout.details.map((k, i) => (
            <tr key={k}>
              <Td>{DETAIL_LABEL[k]}</Td>
              <Td>
                <OrderInput name={`detail_${k}`} value={i + 1} label={`Order of ${DETAIL_LABEL[k]}`} />
              </Td>
            </tr>
          ))}
        </Table>
      </section>
      <section className="space-y-2">
        <h2 className="font-semibold">Side panel</h2>
        <p className="text-sm text-slate-600">Associations right after Properties share its card.</p>
        <Table head={["Panel", "Order"]}>
          {layout.pane.map((k, i) => (
            <tr key={k}>
              <Td>{PANE_LABEL[k]}</Td>
              <Td>
                <OrderInput name={`pane_${k}`} value={i + 1} label={`Order of ${PANE_LABEL[k]}`} />
              </Td>
            </tr>
          ))}
        </Table>
      </section>
      {children}
    </ActionForm>
  );
}
