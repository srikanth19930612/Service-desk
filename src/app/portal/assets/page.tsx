import Link from "next/link";
import { ActionForm, FieldError } from "@/components/action-form";
import { ListScreen, ModuleIcon, Paging, ViewSelector } from "@/components/screens";
import { cx, Field, Input, Table, Td } from "@/components/ui";
import { requireUser } from "@/lib/auth/session";
import { incidentTemplate, loadPortalProfile, visibleTemplates } from "@/lib/portal";
import {
  ASSET_VIEWS,
  assetViewsFor,
  AUDIT_WORDS,
  auditsWaiting,
  departmentAssets,
  matchesReceipt,
  myAssets,
  myAuditQuestions,
  myConsumables,
  myLicences,
  oversight,
  parseAssetView,
  parseReceipt,
  RECEIPT_FILTERS,
  teamAssets,
  type AssetView,
  type AuditQuestion,
  type ReceiptFilter,
} from "@/lib/portal-assets";
import { getSetting } from "@/lib/settings";
import { formatRef } from "@/lib/requests/ref";
import { formatDate } from "@/lib/time";
import { HOLDER_NOTE_MAX } from "@/lib/assets/audits";
import { acknowledgeAsset, answerAudit } from "./actions";

const day = (d: Date | null | undefined) => (d ? formatDate(d) : "—");

const RECEIPT: Record<string, string> = {
  ACCEPTED: "You confirmed you have it.",
  REJECTED: "You told us you do not have it. The IT team will follow up.",
  PENDING: "Waiting for you",
};

const EMPTY: Record<AssetView, string> = {
  assets: "Nothing is assigned to you.",
  loans: "Nothing is on loan to you.",
  consumables: "No consumables were given to you.",
  licences: "No software licence is allocated to you.",
  department: "Nothing is assigned to your department or its people.",
  team: "Nothing is assigned to the people who report to you.",
};

const NOTE: Record<Exclude<AssetView, "department">, string> = {
  assets: "Equipment the IT team has given you. If something here is not with you, tell us.",
  loans: "Equipment lent to you, and when it is due back.",
  consumables: "Supplies the IT team has given you, such as toner or cables.",
  licences: "Software licences allocated to you by name.",
  team: "Equipment held by the people who report to you. To change anything, raise a request.",
};

// Phase 342: someone else's answer to "do you have it?", as a head or manager reads it.
const THEIR_RECEIPT: Record<string, string> = { ACCEPTED: "Confirmed", REJECTED: "Says they do not have it", PENDING: "Not answered yet" };

const href = (view: AssetView, receipt: ReceiptFilter = "all") => `/portal/assets${view === "assets" ? (receipt === "all" ? "" : `?receipt=${receipt}`) : `?view=${view}`}`;

// Only what the person needs: what was issued to them, never CMDB or other people's data.
// Phase 341: their assets, loans, consumables and software licences, as the reference's Assets tab.
export default async function MyAssetsPage({ searchParams }: PageProps<"/portal/assets">) {
  const user = await requireUser();
  const sp = await searchParams;
  // Phase 342: the department and team views only for those who head a department or may see their reports' things.
  const scope = await oversight(user.id);
  const allowed = assetViewsFor(scope);
  const asked = parseAssetView(sp.view);
  const view: AssetView = allowed.includes(asked) ? asked : "assets";
  const receipt = view === "assets" ? parseReceipt(sp.receipt) : "all";
  const others = view === "department" ? await departmentAssets(scope.departments.map((d) => d.id)) : view === "team" ? await teamAssets(scope.reports) : [];
  const [assets, questions, consumables, licences, incident, settings] = await Promise.all([
    myAssets(user.id),
    // Phase 363: the open audits that ask this person about their own assets. Their own view only:
    // the department and team views never carry a question or an answer.
    view === "assets" ? myAuditQuestions(user.id) : ([] as AuditQuestion[]),
    myConsumables(user.id),
    myLicences(user.id),
    // "Report an issue" opens the incident template the requester may use; the form checks the asset is theirs.
    loadPortalProfile(user.id)
      .then(visibleTemplates)
      .then((templates) => incidentTemplate(templates)),
    getSetting("requests"),
  ]);
  const shown = view === "loans" ? assets.filter((a) => a.loan) : assets.filter((a) => matchesReceipt(a.receipt?.status, receipt));
  const pending = view === "assets" && (receipt === "all" || receipt === "waiting") ? assets.filter((a) => a.receipt?.status === "PENDING") : [];
  const questionsOf = Map.groupBy(questions, (q) => q.assetId);
  const waiting = auditsWaiting(questions);
  const total = view === "consumables" ? consumables.length : view === "licences" ? licences.length : view === "department" || view === "team" ? others.length : shown.length;
  const views = allowed.map((v) => ({ key: v, label: ASSET_VIEWS[v], href: href(v) }));
  const note =
    view === "department"
      ? `Equipment assigned to ${scope.departments.map((d) => d.name).join(", ")}, held by its people, or lent to it. To change anything, raise a request.`
      : NOTE[view];

  return (
    <ListScreen
      selector={<ViewSelector title={ASSET_VIEWS[view]} label="Asset views" current={view} views={views} />}
      right={
        view === "assets" ? (
          <nav aria-label="Receipt" className="flex flex-wrap items-center gap-1">
            {(Object.keys(RECEIPT_FILTERS) as ReceiptFilter[]).map((r) => (
              <Link
                key={r}
                href={href("assets", r)}
                aria-current={r === receipt ? "page" : undefined}
                className={cx(
                  "inline-flex h-[1.6667rem] items-center rounded-full border px-2.5 text-[0.8rem]",
                  r === receipt ? "border-indigo-600 bg-indigo-50 font-medium text-indigo-700" : "border-sd-input text-sd-muted hover:bg-slate-50",
                )}
              >
                {RECEIPT_FILTERS[r]}
              </Link>
            ))}
          </nav>
        ) : null
      }
      paging={<Paging total={total} page={1} size={Math.max(1, total)} hrefFor={() => href(view, receipt)} />}
      below={<p className="text-[0.8rem] text-sd-muted">{note}</p>}
    >
      {waiting ? (
        // Not a div.rounded-lg: those are the receipt bands below.
        <p data-audit-notice className="mx-4 mb-3 rounded-md border border-sd-border bg-amber-50 px-3 py-2 text-[0.8667rem] text-sd-text md:mx-6">
          {waiting === 1 ? "1 asset is" : `${waiting} assets are`} waiting for your answer in an asset audit. Mark each one {AUDIT_WORDS.FOUND} if you have it, or {AUDIT_WORDS.MISSING} if you do not.
          {receipt !== "all" ? (
            <>
              {" "}
              <Link href={href("assets")} className="text-sd-ref underline">
                Show all my assets
              </Link>
            </>
          ) : null}
        </p>
      ) : null}
      {pending.length ? (
        <div className="space-y-2 px-4 pb-3 md:px-6">
          {/* Each band is the only div.rounded-lg on the page: the tests find an asset's receipt by it. */}
          {pending.map((a) => (
            <div key={a.receipt!.id} className="rounded-lg border border-sd-border bg-indigo-50 p-3">
              <p className="text-[0.8667rem] text-sd-text">
                Please confirm you have {a.name} ({a.tag}).
              </p>
              <ActionForm action={acknowledgeAsset.bind(null, a.receipt!.id)} hideSubmit className="mt-3 space-y-2">
                <Field label="Comment (needed if you do not have it)" name="comment" id={`ack-comment-${a.receipt!.id}`}>
                  <Input name="comment" id={`ack-comment-${a.receipt!.id}`} />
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
      {view === "department" || view === "team" ? (
        // Read only: no receipt buttons and no "Report an issue" for someone else's equipment.
        <Table flush head={["Asset", "Product", "Held by", ...(view === "department" ? ["Department"] : []), "Return by", "Receipt"]} empty={EMPTY[view]}>
          {others.map((a) => (
            <tr key={a.id}>
              <Td>
                <div className="flex items-center gap-2">
                  <ModuleIcon module="asset" />
                  <span className="text-[0.8667rem] text-sd-text">{a.name}</span>
                  <span className="text-[0.8rem] text-sd-ref">{a.tag}</span>
                </div>
              </Td>
              <Td>{a.product}</Td>
              <Td>{a.heldBy ?? "—"}</Td>
              {view === "department" ? <Td>{a.department ?? "—"}</Td> : null}
              <Td className="whitespace-nowrap">{day(a.dueAt)}</Td>
              <Td>{(a.receipt && THEIR_RECEIPT[a.receipt]) ?? "—"}</Td>
            </tr>
          ))}
        </Table>
      ) : view === "consumables" ? (
        <Table flush head={["Item", "Quantity", "Given on", "For request"]} empty={EMPTY.consumables}>
          {consumables.map((c) => (
            <tr key={c.id}>
              <Td>
                <span className="pl-1.5 text-[0.8667rem] text-sd-text md:pl-3.5">{c.name}</span>
              </Td>
              <Td className="whitespace-nowrap">
                {c.quantity} {c.unit}
              </Td>
              <Td className="whitespace-nowrap">{day(c.issuedAt)}</Td>
              <Td className="whitespace-nowrap">
                {c.request ? (
                  <Link href={`/portal/requests/${c.request.number}`} className="text-sd-ref hover:underline">
                    {formatRef(c.request, settings)}
                  </Link>
                ) : (
                  "—"
                )}
              </Td>
            </tr>
          ))}
        </Table>
      ) : view === "licences" ? (
        <Table flush head={["Software", "Licence", "Allocated on", "Expires"]} empty={EMPTY.licences}>
          {licences.map((l) => (
            <tr key={l.id}>
              <Td>
                <span className="pl-1.5 text-[0.8667rem] text-sd-text md:pl-3.5">{l.software}</span>
              </Td>
              <Td>{l.licence}</Td>
              <Td className="whitespace-nowrap">{day(l.allocatedAt)}</Td>
              <Td className="whitespace-nowrap">{l.expiresAt ? day(l.expiresAt) : "Does not expire"}</Td>
            </tr>
          ))}
        </Table>
      ) : (
        <Table
          flush
          head={[
            "Asset",
            "Product",
            "Serial number",
            view === "loans" ? "Lent on" : "Assigned on",
            "Return by",
            "Receipt",
            // Phase 363: only while an audit asks this person about something of theirs.
            ...(questions.length ? ["Audit"] : []),
            <span key="r" className="sr-only">
              Report
            </span>,
          ]}
          empty={view === "assets" && receipt !== "all" ? `None of your assets is "${RECEIPT_FILTERS[receipt]}".` : EMPTY[view]}
        >
          {shown.map((a) => (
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
              <Td className="whitespace-nowrap">{day(view === "loans" ? a.loan?.loanedAt : a.assignedAt)}</Td>
              <Td className="whitespace-nowrap">{day(a.loan?.dueAt)}</Td>
              <Td>{(a.receipt && RECEIPT[a.receipt.status]) ?? "—"}</Td>
              {questions.length ? (
                <Td>
                  {questionsOf.get(a.id)?.map((q) => <AuditCell key={q.itemId} q={q} name={a.name} tag={a.tag} />) ?? "—"}
                </Td>
              ) : null}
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
          ))}
        </Table>
      )}
    </ListScreen>
  );
}

const auditButton = "rounded-md border px-2.5 py-1 text-[0.8rem] font-medium";

/**
 * Phase 363: one audit's question about one of the person's assets. Waiting: the two answers.
 * Answered: their answer, which they may change while the audit is open. Recorded by a technician:
 * the result only. The buttons are named with the asset, since every row has the same two.
 */
function AuditCell({ q, name, tag }: { q: AuditQuestion; name: string; tag: string }) {
  const noteId = `audit-note-${q.itemId}`;
  return (
    <div data-audit-item={q.state} className="min-w-[14rem] py-1 text-[0.8rem]">
      <p className="text-sd-muted">Being audited: {q.audit}</p>
      {q.result ? (
        <p data-audit-result className="mt-0.5 text-sd-text">
          <span className="font-semibold">{AUDIT_WORDS[q.result]}</span>
          {q.state === "answered" ? ` (your answer${q.answeredAt ? `, ${formatDate(q.answeredAt)}` : ""})` : " (recorded by the IT team)"}
          {q.note ? <span className="block text-sd-muted">Your note: {q.note}</span> : null}
        </p>
      ) : null}
      {q.state === "recorded" ? null : (
        <ActionForm action={answerAudit.bind(null, q.itemId)} hideSubmit className="mt-1.5 space-y-1.5">
          <div>
            <label htmlFor={noteId} className="block text-sd-muted">
              Note for {name} (optional)
            </label>
            <input id={noteId} name="note" defaultValue={q.note ?? ""} maxLength={HOLDER_NOTE_MAX} className="mt-0.5 h-[1.75rem] w-full rounded-md border border-sd-input bg-white px-2 text-[0.8rem] text-sd-text" />
            <FieldError name="note" />
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            {q.state === "answered" ? <span className="text-sd-muted">Change to:</span> : null}
            <button type="submit" name="answer" value="audited" aria-label={`Mark ${name} (${tag}) as ${AUDIT_WORDS.FOUND}`} className={cx(auditButton, "border-indigo-600 bg-indigo-600 text-white hover:bg-indigo-700")}>
              {AUDIT_WORDS.FOUND}
            </button>
            <button type="submit" name="answer" value="missing" aria-label={`Report ${name} (${tag}) as ${AUDIT_WORDS.MISSING}`} className={cx(auditButton, "border-slate-300 bg-white text-sd-text hover:bg-slate-50")}>
              {AUDIT_WORDS.MISSING}
            </button>
          </div>
        </ActionForm>
      )}
    </div>
  );
}
