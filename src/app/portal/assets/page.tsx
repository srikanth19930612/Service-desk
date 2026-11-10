import Link from "next/link";
import { ActionForm, FieldError } from "@/components/action-form";
import { ListScreen, ModuleIcon, Paging, ViewSelector } from "@/components/screens";
import { Field, Input, Table, Td } from "@/components/ui";
import { requireUser } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { incidentTemplate, loadPortalProfile, visibleTemplates } from "@/lib/portal";
import { formatDateTime } from "@/lib/time";
import { acknowledgeAsset } from "./actions";

const day = (d: Date | null | undefined) => (d ? formatDateTime(d).split(",")[0] : "—");

const RECEIPT: Record<string, string> = {
  ACCEPTED: "You confirmed you have it.",
  REJECTED: "You told us you do not have it. The IT team will follow up.",
  PENDING: "Waiting for you",
};

// Only what the person needs: their own assets, never CMDB or other people's data.
export default async function MyAssetsPage() {
  const user = await requireUser();
  const [assets, loans, incident] = await Promise.all([
    db.asset.findMany({
      where: { userId: user.id, isDeleted: false },
      orderBy: { name: "asc" },
      select: {
        id: true,
        name: true,
        tag: true,
        serialNumber: true,
        assignedAt: true,
        product: { select: { name: true } },
        acknowledgements: { where: { userId: user.id }, orderBy: { requestedAt: "desc" }, take: 1, select: { id: true, status: true } },
      },
    }),
    db.assetLoan.findMany({ where: { userId: user.id, returnedAt: null, asset: { isDeleted: false } }, select: { assetId: true, dueAt: true } }),
    // "Report an issue" opens the incident template the requester may use; the form checks the asset is theirs.
    loadPortalProfile(user.id)
      .then(visibleTemplates)
      .then((templates) => incidentTemplate(templates)),
  ]);
  const due = new Map(loans.map((l) => [l.assetId, l.dueAt]));
  const pending = assets.flatMap((a) => (a.acknowledgements[0]?.status === "PENDING" ? [{ asset: a, ackId: a.acknowledgements[0].id }] : []));

  return (
    <ListScreen
      selector={<ViewSelector title="My assets" label="Asset views" />}
      paging={<Paging total={assets.length} page={1} size={Math.max(1, assets.length)} hrefFor={() => "/portal/assets"} />}
      below={<p className="text-[0.8rem] text-sd-muted">Equipment the IT team has given you. If something here is not with you, tell us.</p>}
    >
      {pending.length ? (
        <div className="space-y-2 px-4 pb-3 md:px-6">
          {/* Each band is the only div.rounded-lg on the page: the tests find an asset's receipt by it. */}
          {pending.map(({ asset: a, ackId }) => (
            <div key={ackId} className="rounded-lg border border-sd-border bg-indigo-50 p-3">
              <p className="text-[0.8667rem] text-sd-text">
                Please confirm you have {a.name} ({a.tag}).
              </p>
              <ActionForm action={acknowledgeAsset.bind(null, ackId)} hideSubmit className="mt-3 space-y-2">
                <Field label="Comment (needed if you do not have it)" name="comment" id={`ack-comment-${ackId}`}>
                  <Input name="comment" id={`ack-comment-${ackId}`} />
                  <FieldError name="comment" />
                </Field>
                <div className="flex gap-2">
                  <button type="submit" name="answer" value="yes" className="rounded-md bg-indigo-600 px-3 py-1.5 text-sm font-medium text-white hover:bg-indigo-700">
                    Yes, I have it
                  </button>
                  <button type="submit" name="answer" value="no" className="rounded-md border border-slate-300 bg-white px-3 py-1.5 text-sm">
                    No, I do not
                  </button>
                </div>
              </ActionForm>
            </div>
          ))}
        </div>
      ) : null}
      <Table
        flush
        head={[
          "Asset",
          "Product",
          "Serial number",
          "Assigned on",
          "Return by",
          "Receipt",
          <span key="r" className="sr-only">
            Report
          </span>,
        ]}
        empty="Nothing is assigned to you."
      >
        {assets.map((a) => {
          const ack = a.acknowledgements[0];
          return (
            <tr key={a.id}>
              <Td>
                <div className="flex items-center gap-2">
                  <ModuleIcon module="asset" />
                  <span className="text-[0.8667rem] text-sd-text">{a.name}</span>
                  <span className="text-[0.8rem] text-sd-ref">{a.tag}</span>
                </div>
              </Td>
              <Td>{a.product.name}</Td>
              <Td>{a.serialNumber || "—"}</Td>
              <Td className="whitespace-nowrap">{day(a.assignedAt)}</Td>
              <Td className="whitespace-nowrap">{day(due.get(a.id))}</Td>
              <Td>{(ack && RECEIPT[ack.status]) ?? "—"}</Td>
              <Td>
                {incident ? (
                  <Link
                    href={`/portal/new/${incident.id}?asset=${a.id}`}
                    aria-label={`Report an issue with ${a.name}`}
                    className="ml-auto inline-flex h-[1.6667rem] shrink-0 items-center whitespace-nowrap rounded-full border border-sd-input px-2.5 text-[0.8rem] text-sd-muted hover:bg-slate-50"
                  >
                    Report an issue
                  </Link>
                ) : null}
              </Td>
            </tr>
          );
        })}
      </Table>
    </ListScreen>
  );
}
