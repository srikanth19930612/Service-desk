import { ActionForm, ConfirmButton } from "@/components/action-form";
import { RequestLayoutForm } from "@/components/request-layout-form";
import { Checkbox, PageHeader, Table, Td } from "@/components/ui";
import { MAX_PORTAL_PROPERTIES, PORTAL_CARDS, PORTAL_PROPERTIES, portalRequestPageOf } from "@/lib/portal-request-page";
import { requireAdmin } from "@/lib/auth/session";
import { DEFAULT_REQUEST_LAYOUT, parseRequestLayout } from "@/lib/request-layout";
import { getSetting } from "@/lib/settings";
import { resetOrgRequestLayoutAction, resetPortalRequestPageAction, saveOrgRequestLayoutAction, savePortalRequestPageAction } from "./actions";

const placeInput = "h-8 w-20 rounded border border-sd-input px-2 text-[0.8667rem]";

export default async function RequestLayoutAdminPage() {
  await requireAdmin("admin.helpdesk");
  const org = await getSetting("requestLayout");
  const layout = parseRequestLayout(org.layout) ?? DEFAULT_REQUEST_LAYOUT;
  const portalPage = await getSetting("portalRequestPage");
  const requester = portalRequestPageOf(portalPage.layout);
  // Picked properties first, in their order, then the rest in the list's order.
  const properties = [...requester.properties, ...PORTAL_PROPERTIES.map(([k]) => k).filter((k) => !requester.properties.includes(k))];
  const propertyLabel = Object.fromEntries(PORTAL_PROPERTIES) as Record<string, string>;
  const cardLabel = Object.fromEntries(PORTAL_CARDS) as Record<string, string>;
  return (
    <div className="max-w-3xl space-y-4">
      <PageHeader
        title="Request details page"
        description="How technicians see a request: the order of its tabs and which go under More, the Details tab's blocks and the side panel. The properties inside the panel keep their order."
        actions={org.layout ? <ConfirmButton action={resetOrgRequestLayoutAction} label="Back to the standard layout" variant="secondary" confirm="Use the standard layout again?" /> : null}
      />
      <RequestLayoutForm layout={layout} action={saveOrgRequestLayoutAction} submitLabel="Save layout">
        <Checkbox name="allowPersonal" label="Allow technicians to edit their layout" defaultChecked={org.allowPersonal} />
      </RequestLayoutForm>

      {/* The requester layout: the portal's request page. */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-sd-border pt-6">
        <div>
          <h2 className="text-lg font-semibold">Requester layout</h2>
          <p className="text-sm text-slate-600">
            How requesters see a request on the portal: the properties in its side panel (at most {MAX_PORTAL_PROPERTIES}), in order, and a Requester details card.
            Requester and Approval status show where they apply (a request raised for someone else; approvals the requester may see).
          </p>
        </div>
        {portalPage.layout ? <ConfirmButton action={resetPortalRequestPageAction} label="Back to the standard requester layout" variant="secondary" confirm="Use the standard requester layout again?" /> : null}
      </div>
      <ActionForm action={savePortalRequestPageAction} submitLabel="Save requester layout" className="space-y-6">
        <section className="space-y-2">
          <h3 className="font-semibold">Properties</h3>
          <p className="text-sm text-slate-600">Ticked properties show in this order: smaller numbers first; equal numbers keep the list&apos;s order.</p>
          <Table head={["Property", "Show", "Place"]}>
            {properties.map((k, i) => (
              <tr key={k}>
                <Td>{propertyLabel[k]}</Td>
                <Td>
                  <input type="checkbox" name={`pshow_${k}`} defaultChecked={requester.properties.includes(k)} aria-label={`Show ${propertyLabel[k]} to requesters`} className="h-4 w-4 accent-indigo-600" />
                </Td>
                <Td>
                  <input type="number" name={`pplace_${k}`} min={1} defaultValue={i + 1} aria-label={`Place of ${propertyLabel[k]} for requesters`} className={placeInput} />
                </Td>
              </tr>
            ))}
          </Table>
        </section>
        <section className="space-y-2">
          <h3 className="font-semibold">Side panel</h3>
          <Table head={["Card", "Place"]}>
            {requester.cards.map((k, i) => (
              <tr key={k}>
                <Td>{cardLabel[k]}</Td>
                <Td>
                  <input type="number" name={`pcard_${k}`} min={1} defaultValue={i + 1} aria-label={`Place of the ${cardLabel[k]} card for requesters`} className={placeInput} />
                </Td>
              </tr>
            ))}
          </Table>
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
