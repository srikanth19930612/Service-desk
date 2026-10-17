import { ActionForm, FieldError } from "@/components/action-form";
import { Card, Field, Input } from "@/components/ui";
import { requireUser } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { formatDateTime } from "@/lib/time";
import { acknowledgeAsset } from "./actions";

// Only what the person needs: their own assets, never CMDB or other people's data.
export default async function MyAssetsPage() {
  const user = await requireUser();
  const [assets, loans] = await Promise.all([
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
  ]);
  const due = new Map(loans.map((l) => [l.assetId, l.dueAt]));

  return (
    <div className="space-y-4">
      <h1 className="text-xl font-semibold">My assets</h1>
      <p className="text-sm text-slate-600">Equipment the IT team has given you. If something here is not with you, tell us.</p>
      {assets.length === 0 ? <p className="text-sm text-slate-500">Nothing is assigned to you.</p> : null}
      {assets.map((a) => {
        const ack = a.acknowledgements[0];
        return (
          <Card key={a.id} className="p-4">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <span className="font-medium">{a.name}</span>
              <span className="text-xs text-slate-500">
                {a.tag}
                {a.serialNumber ? ` · serial ${a.serialNumber}` : ""} · {a.product.name}
              </span>
            </div>
            <p className="mt-1 text-xs text-slate-500">
              {a.assignedAt ? `Yours since ${formatDateTime(a.assignedAt)}` : ""}
              {due.has(a.id) ? ` · on loan, please return by ${formatDateTime(due.get(a.id)!).split(",")[0]}` : ""}
            </p>
            {ack?.status === "PENDING" ? (
              <ActionForm action={acknowledgeAsset.bind(null, ack.id)} hideSubmit className="mt-3 space-y-2">
                <p className="text-sm">Do you have this?</p>
                <Field label="Comment (needed if you do not have it)" name="comment" id={`ack-comment-${ack.id}`}>
                  <Input name="comment" id={`ack-comment-${ack.id}`} />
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
            ) : ack ? (
              <p className="mt-2 text-xs text-slate-500">{ack.status === "ACCEPTED" ? "You confirmed you have it." : "You told us you do not have it. The IT team will follow up."}</p>
            ) : null}
          </Card>
        );
      })}
    </div>
  );
}
