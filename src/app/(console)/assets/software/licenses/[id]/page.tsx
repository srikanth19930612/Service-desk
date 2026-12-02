import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { ActionForm, ConfirmButton, FieldError } from "@/components/action-form";
import { RecordFieldValues } from "@/components/record-field-inputs";
import { ButtonLink, Card, Field, Input, PageHeader, Select, Table, Td } from "@/components/ui";
import { UserPicker } from "@/components/user-picker";
import { HistoryTab } from "@/components/work-tabs";
import { maskKey, RENEWAL_LABELS } from "@/lib/assets/software";
import { can, requireUser } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { dayText } from "@/lib/history-values";
import { formatDateTime } from "@/lib/time";
import { addDowngradeAction, allocateAction, deleteLicenseAction, releaseAction, removeDowngradeAction } from "../../actions";

const HISTORY_LABELS = {
  "license.created": "Licence added",
  "license.updated": "Updated",
  "license.seat_allocated": "Seat given",
  "license.seat_released": "Seat released",
  "license.downgrade_added": "Downgrade right added",
  "license.downgrade_removed": "Downgrade right removed",
};

export default async function LicensePage({ params, searchParams }: PageProps<"/assets/software/licenses/[id]">) {
  const user = await requireUser();
  if (!can(user, "assets", "view")) redirect("/forbidden");
  const { id } = await params;
  const tab = String((await searchParams).tab ?? "seats");
  const license = await db.softwareLicense.findUnique({
    where: { id },
    include: {
      licenseTypeRow: { select: { name: true } },
      software: true,
      vendor: { select: { name: true } },
      site: { select: { name: true } },
      department: { select: { name: true } },
      downgrades: { include: { software: { select: { name: true } } }, orderBy: { createdAt: "asc" } },
      allocations: { include: { asset: { select: { id: true, tag: true, name: true, isDeleted: true } }, user: { select: { name: true, email: true } } }, orderBy: { createdAt: "asc" } },
    },
  });
  if (!license) notFound();
  const canEdit = can(user, "assets", "edit");
  const keyAdmin = can(user, "admin.assets", "manage");
  const otherSoftware = canEdit
    ? await db.software.findMany({
        where: { isActive: true, id: { notIn: [license.softwareId, ...license.downgrades.map((d) => d.softwareId)] } },
        orderBy: { name: "asc" },
        select: { id: true, name: true },
      })
    : [];
  const used = license.allocations.length;
  const day = (d: Date | null) => (d ? formatDateTime(d).split(",")[0] : "—");

  return (
    <div className="space-y-4">
      <PageHeader back={{ href: "/assets/software", label: "Software and licences" }}
        title={license.name}
        description={`${license.software.name} · ${used} of ${license.seats ?? "unlimited"} seats in use`}
        actions={
          <>
            {canEdit ? (
              <ButtonLink href={`/assets/software/licenses/${id}/edit`} variant="secondary">
                Edit
              </ButtonLink>
            ) : null}
            {can(user, "assets", "delete") ? <ConfirmButton action={deleteLicenseAction.bind(null, id)} label="Delete" variant="ghost" confirm="Delete this licence and free its seats?" /> : null}
          </>
        }
      />
      <Card className="grid gap-3 p-4 text-sm sm:grid-cols-4">
        <div>
          <div className="text-xs text-slate-500">Type</div>
          {license.licenseTypeRow ? `${license.licenseTypeRow.name} · ` : ""}
          {license.licenseType.replace("_", " ").toLowerCase()}
        </div>
        <div>
          <div className="text-xs text-slate-500">Vendor</div>
          {license.vendor?.name ?? "—"}
        </div>
        <div>
          <div className="text-xs text-slate-500">Purchased / expires</div>
          {/* Phase 332: days typed on the form, shown as those days in every zone. */}
          {dayText(license.purchaseDate)} / {license.expiresAt ? dayText(license.expiresAt) : "never"}
        </div>
        <div>
          <div className="text-xs text-slate-500">Licence key</div>
          {license.licenseKey ? (
            can(user, "admin.assets", "manage") ? (
              <details>
                <summary className="cursor-pointer font-mono text-xs">{maskKey(license.licenseKey)} (show)</summary>
                <code className="mt-1 block break-all rounded bg-slate-50 p-1 text-xs" data-testid="license-key">
                  {license.licenseKey}
                </code>
              </details>
            ) : (
              <span className="font-mono text-xs">{maskKey(license.licenseKey)}</span>
            )
          ) : (
            "—"
          )}
        </div>
        <div>
          <div className="text-xs text-slate-500">Organisation licence</div>
          {license.isOrganization ? "Yes" : "No"}
        </div>
        <div>
          <div className="text-xs text-slate-500">Allocated to site</div>
          {license.site?.name ?? "—"}
        </div>
        <div>
          <div className="text-xs text-slate-500">Purchased for</div>
          {license.department?.name ?? "—"}
        </div>
        <div>
          <div className="text-xs text-slate-500">Renewal type</div>
          {license.renewalType ? RENEWAL_LABELS[license.renewalType] : "—"}
        </div>
        {license.notes ? <p className="whitespace-pre-wrap text-slate-600 sm:col-span-4">{license.notes}</p> : null}
      </Card>
      <Card className="p-4">
        <h2 className="mb-1 font-semibold">Downgrade rights</h2>
        <p className="mb-3 text-sm text-slate-600">Installations of these titles may use this licence&apos;s seats too, each with its own key.</p>
        <Table head={["Software", "Licence key", ""]} empty="No downgrade rights.">
          {license.downgrades.map((d) => (
            <tr key={d.id} data-downgrade={d.software.name}>
              <Td>{d.software.name}</Td>
              <Td className="font-mono text-xs">{d.licenseKey ? (keyAdmin ? d.licenseKey : maskKey(d.licenseKey)) : "—"}</Td>
              <Td className="text-right">{canEdit ? <ConfirmButton action={removeDowngradeAction.bind(null, id, d.id)} label="Remove" variant="ghost" /> : null}</Td>
            </tr>
          ))}
        </Table>
        {canEdit && otherSoftware.length ? (
          <ActionForm action={addDowngradeAction.bind(null, id)} submitLabel="Add" className="mt-3 grid gap-3 sm:grid-cols-2">
            <Field label="Software" name="softwareId" id="downgrade-software">
              <Select id="downgrade-software" name="softwareId" options={otherSoftware.map((x) => ({ value: x.id, label: x.name }))} placeholder="— Select —" />
              <FieldError name="softwareId" />
            </Field>
            {keyAdmin ? (
              <Field label="Licence key" name="licenseKey" id="downgrade-key">
                <Input id="downgrade-key" name="licenseKey" autoComplete="off" maxLength={2000} />
              </Field>
            ) : null}
          </ActionForm>
        ) : null}
      </Card>
      <RecordFieldValues module="LICENSE" values={license.customFields} />

      <nav className="flex gap-1 border-b border-slate-200 text-sm" aria-label="Licence sections">
        {[
          ["seats", "Seats"],
          ["history", "History"],
        ].map(([key, label]) => (
          <Link
            key={key}
            href={`/assets/software/licenses/${id}?tab=${key}`}
            className={`-mb-px border-b-2 px-3 py-2 ${tab === key ? "border-indigo-600 font-medium text-indigo-700" : "border-transparent text-slate-600"}`}
          >
            {label}
          </Link>
        ))}
      </nav>
      {tab === "history" ? (
        <HistoryTab entity={{ type: "SoftwareLicense", id }} labels={HISTORY_LABELS} />
      ) : (
        <div className="space-y-4">
          <Table head={["Given to", "Since", ""]} empty="No seats given yet.">
            {license.allocations.map((a) => (
              <tr key={a.id}>
                <Td>
                  {a.asset ? (
                    <Link href={`/assets/${a.asset.id}`} className="text-indigo-700 hover:underline">
                      {a.asset.tag} {a.asset.name}
                    </Link>
                  ) : (
                    `${a.user?.name} (${a.user?.email})`
                  )}
                </Td>
                <Td>{day(a.createdAt)}</Td>
                <Td className="text-right">{canEdit ? <ConfirmButton action={releaseAction.bind(null, id, a.id)} label="Release" variant="ghost" /> : null}</Td>
              </tr>
            ))}
          </Table>
          {canEdit ? (
            <Card className="p-4">
              <h3 className="mb-2 text-sm font-semibold">Give a seat</h3>
              <ActionForm action={allocateAction.bind(null, id)} submitLabel="Give seat" className="grid gap-3 sm:grid-cols-2">
                <Field label="To an asset (tag)" name="assetTag">
                  <Input name="assetTag" placeholder="AST-12" />
                  <FieldError name="assetTag" />
                </Field>
                <div>
                  <span className="block text-sm font-medium text-slate-700">Or to a person</span>
                  <UserPicker name="userId" label="Or to a person" />
                </div>
              </ActionForm>
            </Card>
          ) : null}
        </div>
      )}
    </div>
  );
}
