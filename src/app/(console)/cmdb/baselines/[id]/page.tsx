import Link from "next/link";
import { notFound } from "next/navigation";
import { ActionForm, ConfirmButton, FieldError } from "@/components/action-form";
import { ActionGroup, ActionsMenu, BackButton, groupItem, ModuleIcon, PropertiesPanel, PropRow, PropSection, RecordScreen } from "@/components/screens";
import { Badge, Field, Input, Table, Td, Textarea } from "@/components/ui";
import { HistoryTab } from "@/components/work-tabs";
import { requireUser } from "@/lib/auth/session";
import { baselineConfigWhereFor, canManageBaselines, describeConfiguration, KIND_LABELS, previewFor, visibleCounts } from "@/lib/cmdb/baselines";
import { db } from "@/lib/db";
import { formatDateTime } from "@/lib/time";
import { createBaselineAction, deleteConfigAction } from "../actions";
import { CreationSwitch } from "../creation-switch";
import { CONFIG_HISTORY_LABELS, deleteConfirm } from "../labels";

const TABS = [
  ["baselines", "Baselines"],
  ["history", "History"],
] as const;

/** The action group's popover, narrowed to fit beside the back button on a phone. */
const popover = "absolute left-0 top-full z-30 mt-1.5 w-[min(20rem,calc(100vw-5.5rem))] rounded-[0.875rem] border border-sd-border bg-white p-3 shadow-pop";

export default async function BaselineConfigPage({ params, searchParams }: PageProps<"/cmdb/baselines/[id]">) {
  const user = await requireUser();
  const { id } = await params;
  const tab = (await searchParams).tab === "history" ? "history" : "baselines";
  const where = baselineConfigWhereFor(user);
  const config = where
    ? await db.baselineConfiguration.findFirst({
        where: { AND: [where, { id }] },
        include: {
          createdBy: { select: { name: true } },
          updatedBy: { select: { name: true } },
          businessView: { select: { id: true, name: true, baseCiId: true, expanded: true } },
          baselines: { orderBy: { version: "desc" }, include: { createdBy: { select: { name: true } } } },
        },
      })
    : null;
  if (!config) notFound();
  const manage = canManageBaselines(user);
  const [applies, preview, counts] = await Promise.all([describeConfiguration(config), previewFor(user, config), visibleCounts(user, config.baselines.map((b) => b.id))]);
  const previewTotal = preview.reduce((n, r) => n + r.count, 0);
  const baselines = config.baselines;
  const nextVersion = (baselines[0]?.version ?? 0) + 1;

  return (
    <RecordScreen
      actions={
        <>
          <BackButton href="/cmdb/baselines" label="Baseline configurations" />
          {manage ? (
            <ActionGroup>
              <details className="relative" data-item="create-baseline">
                <summary className={`${groupItem} list-none [&::-webkit-details-marker]:hidden`}>Create baseline</summary>
                <div className={popover}>
                  {config.isEnabled ? (
                    <ActionForm action={createBaselineAction.bind(null, id)} submitLabel="Create baseline" className="space-y-3">
                      <Field label="Name" name="name" id="baseline-name">
                        <Input id="baseline-name" name="name" defaultValue={`Baseline ${nextVersion}`} maxLength={120} />
                        <FieldError name="name" />
                      </Field>
                      <Field label="Description" name="description" id="baseline-description">
                        <Textarea id="baseline-description" name="description" rows={2} />
                        <FieldError name="description" />
                      </Field>
                      <p className="text-xs text-sd-muted">Captures the fields and relationships of the CIs this configuration covers now, as version {nextVersion}.</p>
                    </ActionForm>
                  ) : (
                    <p className="text-[0.8125rem] text-sd-text">Baseline creation is turned off for this configuration. Turn it on in the details to take baselines.</p>
                  )}
                </div>
              </details>
              <Link href={`/cmdb/baselines/${id}/edit`} className={groupItem}>
                Edit
              </Link>
            </ActionGroup>
          ) : null}
        </>
      }
      menu={
        manage ? (
          <ActionsMenu>
            <ConfirmButton action={deleteConfigAction.bind(null, id)} label="Delete" variant="menu" confirm={deleteConfirm(config.name, baselines.length)} />
          </ActionsMenu>
        ) : null
      }
      icon={<ModuleIcon module="ci" size="lg" />}
      title={config.name}
      badges={<Badge>{KIND_LABELS[config.kind]}</Badge>}
      meta={
        <>
          Created by {config.createdBy?.name ?? "—"} on {formatDateTime(config.createdAt)}
        </>
      }
      tabs={TABS.map(([key, label]) => ({ key, label, href: `/cmdb/baselines/${id}${key === "baselines" ? "" : `?tab=${key}`}` }))}
      current={tab}
      aside={
        <PropertiesPanel
          title="Details"
          sections={
            <PropSection title="Preview CIs">
              {preview.length ? (
                <ul className="space-y-1 text-[0.8125rem]" data-item="preview">
                  {preview.map((r) => (
                    <li key={r.type} className="flex justify-between gap-3">
                      {r.typeId ? (
                        <Link href={`/cmdb?type=${encodeURIComponent(r.typeId)}`} className="text-indigo-700 hover:underline">
                          {r.type}
                        </Link>
                      ) : (
                        <span>{r.type}</span>
                      )}
                      <span className="tabular-nums">{r.count}</span>
                    </li>
                  ))}
                  <li className="flex justify-between gap-3 border-t border-sd-border pt-1 font-semibold">
                    <span>All CIs</span>
                    <span className="tabular-nums">{previewTotal}</span>
                  </li>
                </ul>
              ) : (
                <p className="text-[0.8125rem] text-sd-muted">No CIs you can see match now.</p>
              )}
              <p className="mt-1.5 text-xs text-sd-muted">What a baseline taken now would capture, of the CIs you can see.</p>
            </PropSection>
          }
        >
          <PropRow label="Description">{config.description ? <span className="whitespace-pre-wrap font-normal">{config.description}</span> : null}</PropRow>
          <PropRow label="Baseline type">{KIND_LABELS[config.kind]}</PropRow>
          <PropRow label="Applies to">
            <ul className="space-y-1 py-1.5 font-normal" data-item="applies-to">
              {applies.map((line) => (
                <li key={line}>
                  {config.kind === "BUSINESS_VIEW" && config.businessView ? (
                    <Link href={`/cmdb/business-views/${config.businessView.id}`} className="text-indigo-700 hover:underline">
                      {line}
                    </Link>
                  ) : (
                    line
                  )}
                </li>
              ))}
            </ul>
          </PropRow>
          <PropRow label="Baseline creation">{manage ? <CreationSwitch id={id} on={config.isEnabled} label="Baseline creation" /> : config.isEnabled ? "On" : "Off"}</PropRow>
          <PropRow label="Last updated">
            <span className="font-normal">
              {formatDateTime(config.updatedAt)}
              {config.updatedBy ? ` by ${config.updatedBy.name}` : ""}
            </span>
          </PropRow>
        </PropertiesPanel>
      }
    >
      <div>
        {tab === "history" ? (
          <HistoryTab entity={{ type: "BaselineConfiguration", id }} labels={CONFIG_HISTORY_LABELS} />
        ) : (
          <div className="space-y-4">
            {baselines.length >= 2 ? (
              <form method="get" action={`/cmdb/baselines/${id}/compare`} aria-label="Compare two baselines" className="flex flex-wrap items-end gap-3 text-[0.8125rem]">
                <label className="block font-semibold text-sd-text">
                  Compare
                  <select name="a" defaultValue={String(baselines[1].version)} className="mt-1 block h-[2.125rem] rounded-[0.625rem] border border-sd-input bg-white px-2 text-sd-title">
                    {baselines.map((b) => (
                      <option key={b.id} value={b.version}>
                        Version {b.version} · {b.name}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="block font-semibold text-sd-text">
                  with
                  <select name="b" defaultValue={String(baselines[0].version)} className="mt-1 block h-[2.125rem] rounded-[0.625rem] border border-sd-input bg-white px-2 text-sd-title">
                    {baselines.map((b) => (
                      <option key={b.id} value={b.version}>
                        Version {b.version} · {b.name}
                      </option>
                    ))}
                  </select>
                </label>
                <button type="submit" className="h-[2.125rem] rounded-[0.625rem] border border-sd-input bg-white px-3 font-semibold text-sd-text hover:bg-slate-50">
                  Compare
                </button>
              </form>
            ) : null}
            <Table
              head={["Version", "Name", "Created on", "Created by", "CIs"]}
              empty={config.isEnabled ? "No baselines yet. Create one to capture the CIs as they are now." : "No baselines yet. Baseline creation is turned off for this configuration."}
            >
              {baselines.map((b) => (
                <tr key={b.id}>
                  <Td className="tabular-nums">{b.version}</Td>
                  <Td className="min-w-[10rem]">
                    <Link href={`/cmdb/baselines/${id}/versions/${b.version}`} className="font-semibold text-sd-title hover:text-indigo-700">
                      {b.name}
                    </Link>
                    {b.description ? <p className="mt-0.5 line-clamp-1 text-xs text-sd-muted">{b.description}</p> : null}
                  </Td>
                  <Td className="whitespace-nowrap">{formatDateTime(b.createdAt)}</Td>
                  <Td>{b.createdBy?.name ?? "—"}</Td>
                  <Td className="tabular-nums">{counts.get(b.id) ?? 0}</Td>
                </tr>
              ))}
            </Table>
          </div>
        )}
      </div>
    </RecordScreen>
  );
}
