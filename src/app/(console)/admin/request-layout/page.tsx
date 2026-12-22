import { ActionForm, ConfirmButton } from "@/components/action-form";
import { RequestLayoutForm } from "@/components/request-layout-form";
import { Checkbox, PageHeader } from "@/components/ui";
import { SortableTable } from "@/components/sortable-table";
import { MAX_PORTAL_PROPERTIES, OPTIONAL_PORTAL_TABS, PORTAL_CARDS, PORTAL_DETAIL_BLOCKS, PORTAL_PROPERTIES, PORTAL_TABS, portalRequestPageOf } from "@/lib/portal-request-page";
import { requireAdmin } from "@/lib/auth/session";
import { DEFAULT_REQUEST_LAYOUT, parseRequestLayout } from "@/lib/request-layout";
import { panelCustomFields } from "@/lib/request-layout-store";
import { customProperty } from "@/lib/custom-property";
import { getSetting } from "@/lib/settings";
import { resetOrgRequestLayoutAction, resetPortalRequestPageAction, saveOrgRequestLayoutAction, savePortalRequestPageAction } from "./actions";

const placeInput = "h-8 w-20 rounded border border-sd-input px-2 text-[0.8667rem]";

export default async function RequestLayoutAdminPage() {
  await requireAdmin("admin.helpdesk");
  const org = await getSetting("requestLayout");
  const layout = parseRequestLayout(org.layout) ?? DEFAULT_REQUEST_LAYOUT;
  const portalPage = await getSetting("portalRequestPage");
  const [customFields, portalCustomFields] = await Promise.all([panelCustomFields(), panelCustomFields(true)]);
  const requester = portalRequestPageOf(portalPage.layout);
  // Picked properties first, in their order (a field no longer offered is left out), then the rest.
  const offered: string[] = [...PORTAL_PROPERTIES.map(([k]) => k), ...portalCustomFields.map((f) => customProperty(f.key))];
  const properties = [...requester.properties.filter((k) => offered.includes(k)), ...offered.filter((k) => !(requester.properties as string[]).includes(k))];
  const propertyLabel: Record<string, string> = { ...Object.fromEntries(PORTAL_PROPERTIES), ...Object.fromEntries(portalCustomFields.map((f) => [customProperty(f.key), f.label])) };
  const cardLabel = Object.fromEntries(PORTAL_CARDS) as Record<string, string>;
  const tabLabel = Object.fromEntries(PORTAL_TABS) as Record<string, string>;
  const detailLabel = Object.fromEntries(PORTAL_DETAIL_BLOCKS) as Record<string, string>;
  // The tabs shown first, in order, then the ones left out.
  const portalTabs = [...requester.tabs, ...PORTAL_TABS.map(([k]) => k).filter((k) => !requester.tabs.includes(k))];
  return (
    <div className="max-w-3xl space-y-4">
      <PageHeader
        title="Request details page"
        description="How technicians see a request: the order of its tabs and which go under More, the Details tab's blocks, the side panel and the properties in it."
        actions={org.layout ? <ConfirmButton action={resetOrgRequestLayoutAction} label="Back to the standard layout" variant="secondary" confirm="Use the standard layout again?" /> : null}
      />
      <RequestLayoutForm layout={layout} action={saveOrgRequestLayoutAction} submitLabel="Save layout" customFields={customFields}>
        <Checkbox name="allowPersonal" label="Allow technicians to edit their layout" defaultChecked={org.allowPersonal} />
      </RequestLayoutForm>

      {/* The requester layout: the portal's request page. */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-sd-border pt-6">
        <div>
          <h2 className="text-lg font-semibold">Requester layout</h2>
          <p className="text-sm text-slate-600">
            How requesters see a request on the portal: the properties in its side panel (at most {MAX_PORTAL_PROPERTIES}; additional fields shown in the portal
            included), in order, and a Requester details card.
            Requester and Approval status show where they apply (a request raised for someone else; approvals the requester may see).
          </p>
        </div>
        {portalPage.layout ? <ConfirmButton action={resetPortalRequestPageAction} label="Back to the standard requester layout" variant="secondary" confirm="Use the standard requester layout again?" /> : null}
      </div>
      <ActionForm action={savePortalRequestPageAction} submitLabel="Save requester layout" className="space-y-6">
        <section className="space-y-2">
          <h3 className="font-semibold">Tabs</h3>
          <p className="text-sm text-slate-600">
            Conversations comes first. Approvals shows where requesters may see approvals and the request has them; Escalation on the requester&apos;s own requests
            while the portal lets them escalate (Setup &gt; Portal settings), and wherever they escalated before; the other tabs when ticked, Reminders on the
            requester&apos;s own requests when the portal allows reminders. Tabs ticked under More are folded into a More menu.
          </p>
          <SortableTable
            head={["Tab", "Show", "Under More", "Place"]}
            rows={portalTabs.map((k, i) => ({
              key: k,
              label: `the requesters' ${tabLabel[k]} tab`,
              locked: k === "conversations",
              cells: [
                tabLabel[k],
                OPTIONAL_PORTAL_TABS.includes(k) ? (
                  <input key="show" type="checkbox" name={`ptabshow_${k}`} defaultChecked={requester.tabs.includes(k)} aria-label={`Show the ${tabLabel[k]} tab to requesters`} className="h-4 w-4 accent-indigo-600" />
                ) : (
                  <span key="show" className="text-xs text-slate-500">
                    {k === "conversations" ? "Always first" : "Where it applies"}
                  </span>
                ),
                k === "conversations" ? null : (
                  <input key="more" type="checkbox" name={`ptabmore_${k}`} defaultChecked={requester.more.includes(k)} aria-label={`Put the ${tabLabel[k]} tab under More for requesters`} className="h-4 w-4 accent-indigo-600" />
                ),
                k === "conversations" ? null : (
                  <input key="place" type="number" name={`ptab_${k}`} min={1} defaultValue={i + 1} aria-label={`Place of the ${tabLabel[k]} tab for requesters`} data-order className={placeInput} />
                ),
              ],
            }))}
          />
        </section>
        <section className="space-y-2">
          <h3 className="font-semibold">Details tab</h3>
          <SortableTable
            head={["Block", "Place"]}
            rows={requester.details.map((k, i) => ({
              key: k,
              label: `the requesters' ${detailLabel[k]} block`,
              cells: [
                detailLabel[k],
                <input key="place" type="number" name={`pdetail_${k}`} min={1} defaultValue={i + 1} aria-label={`Place of the ${detailLabel[k]} block for requesters`} data-order className={placeInput} />,
              ],
            }))}
          />
        </section>
        <section className="space-y-2">
          <h3 className="font-semibold">Properties</h3>
          <p className="text-sm text-slate-600">Ticked properties show in this order. Drag a row by its handle or use the arrow keys on it; the numbers can be typed too (smaller first; equal numbers keep the list&apos;s order).</p>
          <SortableTable
            head={["Property", "Show", "Place"]}
            rows={properties.map((k, i) => ({
              key: k,
              label: propertyLabel[k],
              cells: [
                propertyLabel[k],
                <input key="pshow" type="checkbox" name={`pshow_${k}`} defaultChecked={(requester.properties as string[]).includes(k)} aria-label={`Show ${propertyLabel[k]} to requesters`} className="h-4 w-4 accent-indigo-600" />,
                <input key="pplace" type="number" name={`pplace_${k}`} min={1} defaultValue={i + 1} aria-label={`Place of ${propertyLabel[k]} for requesters`} data-order className={placeInput} />,
              ],
            }))}
          />
        </section>
        <section className="space-y-2">
          <h3 className="font-semibold">Side panel</h3>
          <SortableTable
            head={["Card", "Place"]}
            rows={requester.cards.map((k, i) => ({
              key: k,
              label: `the ${cardLabel[k]} card`,
              cells: [
                cardLabel[k],
                <input key="pcard" type="number" name={`pcard_${k}`} min={1} defaultValue={i + 1} aria-label={`Place of the ${cardLabel[k]} card for requesters`} data-order className={placeInput} />,
              ],
            }))}
          />
          <Checkbox
            name="requesterCard"
            label="Show the Requester details card (name and department; email, phone and job title only on the requester's own requests)"
            defaultChecked={requester.requesterCard}
          />
        </section>
      </ActionForm>
    </div>
  );
}
