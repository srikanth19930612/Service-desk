import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { ActionForm, ConfirmButton, FieldError } from "@/components/action-form";
import { Badge, Card, Checkbox, Field, Input, PageHeader, Table, Td } from "@/components/ui";
import { auditCounts, holderCounts } from "@/lib/assets/audits";
import { assetWhereFor } from "@/lib/assets/scope";
import { can, requireUser } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { AUDIT_WORDS } from "@/lib/portal-assets";
import { formatDateTime } from "@/lib/time";
import { askHoldersAction, closeAuditAction, itemStatusAction, scanAction } from "../actions";

const SHOW = 300;
const LABEL = { PENDING: "Not checked", FOUND: "Found", MISSING: "Missing" } as const;
const COLOR = { PENDING: "#94a3b8", FOUND: "#16a34a", MISSING: "#dc2626" } as const;

export default async function AuditPage({ params, searchParams }: PageProps<"/assets/audits/[id]">) {
  const user = await requireUser();
  const scope = assetWhereFor(user, "view");
  if (!scope) redirect("/forbidden");
  const { id } = await params;
  const sp = await searchParams;
  const show = sp.show === "FOUND" || sp.show === "MISSING" || sp.show === "PENDING" ? sp.show : "PENDING";
  // Phase 363: only the items that stand as a holder's own answer from the portal.
  const byHolder = sp.by === "holder" && show !== "PENDING";
  const audit = await db.assetAudit.findUnique({ where: { id }, include: { site: { select: { name: true } }, group: { select: { name: true } } } });
  if (!audit) notFound();
  const [counts, holders, items] = await Promise.all([
    auditCounts(id),
    holderCounts(id),
    db.assetAuditItem.findMany({
      where: { auditId: id, status: show, asset: scope, ...(byHolder ? { holderId: { not: null } } : {}) },
      orderBy: { asset: { tag: "asc" } },
      take: SHOW,
      include: { asset: { select: { id: true, tag: true, name: true, location: true } }, foundBy: { select: { name: true } }, holder: { select: { name: true } } },
    }),
  ]);
  const open = audit.status === "OPEN";
  const canEdit = open && can(user, "assets", "edit");
  // The holders' part shows while they are asked, and afterwards for as long as an answer of theirs stands.
  const holderPart = audit.askHolders || holders.audited + holders.missing > 0;
  const holderLink = (status: "FOUND" | "MISSING", n: number, words: string) => (
    <Link
      href={`/assets/audits/${id}?show=${status}&by=holder`}
      aria-current={byHolder && show === status ? "page" : undefined}
      className={byHolder && show === status ? "font-semibold text-indigo-700 underline" : "text-indigo-700 hover:underline"}
    >
      {n} {words}
    </Link>
  );
  return (
    <div className="space-y-4">
      <PageHeader back={{ href: "/assets/audits", label: "Physical audits" }}
        title={audit.name}
        description={`${[audit.site?.name, audit.group?.name].filter(Boolean).join(" · ")} · started ${formatDateTime(audit.createdAt)}${audit.closedAt ? ` · closed ${formatDateTime(audit.closedAt)}` : ""}`}
        actions={canEdit ? <ConfirmButton action={closeAuditAction.bind(null, id)} label="Close audit" confirm="Close this audit? Assets not found yet are recorded as missing." /> : null}
      />
      <div className="grid gap-3 sm:grid-cols-4">
        {(["PENDING", "FOUND", "MISSING"] as const).map((s) => (
          <Link key={s} href={`/assets/audits/${id}?show=${s}`} aria-current={s === show && !byHolder ? "page" : undefined} className={`rounded-lg border bg-white p-3 ${s === show ? "border-indigo-400" : "border-slate-200 hover:border-indigo-300"}`}>
            <div className="text-xs uppercase tracking-wide text-slate-500">{LABEL[s]}</div>
            <div className="text-2xl font-semibold tabular-nums">{counts[s.toLowerCase() as "pending" | "found" | "missing"]}</div>
          </Link>
        ))}
        <div className="rounded-lg border border-slate-200 bg-white p-3">
          <div className="text-xs uppercase tracking-wide text-slate-500">Progress</div>
          <div className="text-2xl font-semibold tabular-nums">{counts.total ? Math.round(((counts.found + counts.missing) / counts.total) * 100) : 0}%</div>
        </div>
      </div>
      {holderPart || canEdit ? (
        <Card className="space-y-3 p-4">
          <h2 className="font-semibold">Answers from the people who hold the assets</h2>
          {canEdit ? (
            <ActionForm action={askHoldersAction.bind(null, id)} submitLabel="Save" className="space-y-2">
              <Checkbox name="askHolders" defaultChecked={audit.askHolders} label="Ask the people who hold these assets to confirm them" />
              <p className="text-xs text-slate-500">Each person sees the audit on their Assets tab in the portal and marks what they hold Audited or Missing. You can still record any asset yourself; your mark replaces theirs.</p>
            </ActionForm>
          ) : (
            <p className="text-sm text-slate-600">{audit.askHolders ? (open ? "The holders are asked in the portal." : "The holders were asked in the portal.") : "The holders are not asked."}</p>
          )}
          {holderPart ? (
            <p data-holder-answers className="text-sm text-slate-700">
              {holderLink("MISSING", holders.missing, "reported missing by their holder")} · {holderLink("FOUND", holders.audited, "confirmed by their holder")}
              {open && audit.askHolders ? ` · ${holders.waiting} held by someone and not answered yet` : ""}
            </p>
          ) : null}
        </Card>
      ) : null}
      {canEdit ? (
        <Card className="p-4">
          <ActionForm action={scanAction.bind(null, id)} submitLabel="Record as found" className="flex flex-wrap items-end gap-3">
            <Field label="Asset tag" name="tag" hint="Scan the barcode or type the tag.">
              <Input name="tag" autoFocus autoComplete="off" maxLength={100} />
              <FieldError name="tag" />
            </Field>
            <Field label="Where (optional)" name="place">
              <Input name="place" maxLength={200} placeholder="e.g. Room 2.14" />
            </Field>
          </ActionForm>
        </Card>
      ) : null}
      {byHolder ? (
        <p className="text-sm text-slate-600">
          Showing only what a holder {show === "MISSING" ? "reported missing" : "confirmed"}.{" "}
          <Link href={`/assets/audits/${id}?show=${show}`} className="text-indigo-700 hover:underline">
            Show all {LABEL[show].toLowerCase()}
          </Link>
        </p>
      ) : null}
      <Table head={["Tag", "Asset", "Expected at", "Status", ...(show === "FOUND" ? ["Found"] : []), ""]} empty={byHolder ? `No holder has ${show === "MISSING" ? "reported anything missing" : "confirmed anything"}.` : `Nothing ${LABEL[show].toLowerCase()}.`}>
        {items.map((i) => (
          <tr key={i.id}>
            <Td className="whitespace-nowrap text-slate-500">{i.asset.tag}</Td>
            <Td>
              <Link href={`/assets/${i.asset.id}`} className="text-indigo-700 hover:underline">
                {i.asset.name}
              </Link>
              {i.note ? <div className="text-xs text-slate-500">{i.holderId ? `Holder's note: ${i.note}` : i.note}</div> : null}
            </Td>
            <Td>{[i.expectedSite, i.expectedPlace].filter(Boolean).join(" · ") || "—"}</Td>
            <Td>
              <Badge color={COLOR[i.status]}>{LABEL[i.status]}</Badge>
              {/* Phase 363: the status is the holder's own answer from the portal: who gave it and when. */}
              {i.holderId && i.status !== "PENDING" ? (
                <div data-holder-answer className="mt-1 text-xs text-slate-600">
                  Marked {AUDIT_WORDS[i.status]} by the holder: {i.holder?.name ?? "—"} · {formatDateTime(i.holderAnsweredAt)}
                </div>
              ) : null}
            </Td>
            {show === "FOUND" ? (
              <Td className="whitespace-nowrap text-xs">
                {formatDateTime(i.foundAt)} · {i.foundBy?.name ?? "—"}
              </Td>
            ) : null}
            <Td>
              {canEdit && i.status === "PENDING" ? <ConfirmButton action={itemStatusAction.bind(null, id, i.id, "MISSING")} label="Missing" variant="ghost" ariaLabel={`Mark ${i.asset.tag} missing`} /> : null}
              {/* A holder's answer can be settled either way: scanning the tag records it as found; this records it as missing. */}
              {canEdit && i.status !== "PENDING" && i.holderId ? (
                <ConfirmButton
                  action={itemStatusAction.bind(null, id, i.id, "MISSING")}
                  label={i.status === "MISSING" ? "Confirm missing" : "Missing"}
                  variant="ghost"
                  ariaLabel={i.status === "MISSING" ? `Confirm ${i.asset.tag} missing` : `Mark ${i.asset.tag} missing`}
                />
              ) : null}
              {canEdit && i.status !== "PENDING" ? <ConfirmButton action={itemStatusAction.bind(null, id, i.id, "PENDING")} label="Undo" variant="ghost" ariaLabel={`Undo ${i.asset.tag}`} /> : null}
            </Td>
          </tr>
        ))}
      </Table>
      {items.length === SHOW ? <p className="text-sm text-slate-500">Showing the first {SHOW}.</p> : null}
    </div>
  );
}
