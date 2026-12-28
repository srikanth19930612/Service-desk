import Link from "next/link";
import { redirect } from "next/navigation";
import { ActionForm } from "@/components/action-form";
import { MultiUserPicker } from "@/components/multi-user-picker";
import { ButtonLink, cx, PageHeader } from "@/components/ui";
import { RuleSwitch } from "@/components/rule-switch";
import { requirePermission } from "@/lib/auth/session";
import { and, AUTOMATION_GROUPS, AUTOMATION_KINDS, cleanParams, cleanRecipients, kindOf, RECIPIENTS, type AutomationKind, type RecipientKey } from "@/lib/automation-manager/catalogue";
import { managementPeople } from "@/lib/automation-manager/engine";
import { db } from "@/lib/db";
import { formatDateTime } from "@/lib/time";
import { saveManagementAction, switchAction } from "./actions";
import { AutomationEditor } from "./editor";

const one = (v: string | string[] | undefined) => (typeof v === "string" ? v.slice(0, 60) : "");

/**
 * Phase 513: the Automation manager. Ready-made automations, each with a switch; press one to say
 * when, for what and to whom. Everything is off until someone switches it on, and the editor says
 * what would go out before anything does.
 */
export default async function AutomationPage({ searchParams }: PageProps<"/automation">) {
  const { scope } = await requirePermission("admin.automation", "manage");
  if (scope !== "ALL") redirect("/forbidden");
  const sp = await searchParams;
  const [rows, management] = await Promise.all([db.automation.findMany({ orderBy: { createdAt: "asc" } }), managementPeople()]);
  const openId = one(sp.open);
  const newKind = kindOf(one(sp.new));
  const opened = rows.find((r) => r.id === openId) ?? null;
  const kind = opened ? kindOf(opened.kind) : newKind;
  const picking = one(sp.add) === "1" && !kind;
  const showsPanel = Boolean(kind) || picking;

  const people = new Map((await db.user.findMany({ where: { id: { in: rows.flatMap((r) => r.recipients.flatMap((x) => (x.startsWith("user:") ? [x.slice(5)] : []))) } }, select: { id: true, name: true, email: true } })).map((p) => [p.id, p]));
  const toText = (k: AutomationKind, recipients: string[]) =>
    and(cleanRecipients(k, recipients).map((r) => (r.startsWith("user:") ? (people.get(r.slice(5))?.name ?? "someone who left") : RECIPIENTS[r as RecipientKey]))) || "nobody yet";

  return (
    <div>
      <PageHeader
        title="Automation manager"
        description="The desk watches for you and mails the right people. Nothing is sent until you switch it on."
        actions={
          <>
            <ButtonLink href="/automation/log" variant="secondary">
              What was sent
            </ButtonLink>
            <ButtonLink href="/automation?add=1">New automation</ButtonLink>
          </>
        }
      />

      <details className="group mb-5 rounded-lg bg-white shadow-card" open={!management.length} data-management>
        <summary className="flex min-h-12 cursor-pointer list-none flex-wrap items-center gap-x-3 gap-y-1 px-4 py-2.5 text-[0.875rem] [&::-webkit-details-marker]:hidden">
          <span className="font-semibold text-sd-title">Management</span>
          <span className={management.length ? "text-sd-text" : "text-amber-700"}>{management.length ? management.map((m) => m.name).join(", ") : "Nobody yet: choose who should know about contracts and escalations"}</span>
          <span className="ml-auto text-[0.8125rem] font-semibold text-indigo-700">
            <span className="group-open:hidden">Change</span>
            <span className="hidden group-open:inline">Close</span>
          </span>
        </summary>
        <div className="border-t border-sd-border px-4 py-4">
          <ActionForm action={saveManagementAction} submitLabel="Save the list" className="max-w-xl space-y-3">
            <p className="text-[0.8125rem] text-sd-muted">These people get every mail that says “Management”. Change the list here once and all automations follow.</p>
            <MultiUserPicker name="management" label="People in Management" initial={management} />
          </ActionForm>
        </div>
      </details>

      <div className="grid items-start gap-5 xl:grid-cols-[minmax(0,1fr)_25rem]">
        <div className={cx("space-y-5", showsPanel && "hidden xl:block")}>
          {AUTOMATION_GROUPS.map((group) => (
            <section key={group}>
              <h2 className="mb-1.5 text-[0.9375rem] font-semibold text-sd-title">{group}</h2>
              <ul className="divide-y divide-sd-border rounded-lg bg-white shadow-card">
                {AUTOMATION_KINDS.filter((k) => k.group === group).flatMap((k) => {
                  const mine = rows.filter((r) => r.kind === k.key);
                  // A ready-made one nobody has touched yet stands in the list with its usual settings, switched off.
                  return (mine.length ? mine : [null]).map((r) => {
                    const params = cleanParams(k, r?.params ?? {});
                    const recipients = r?.recipients ?? k.defaultRecipients;
                    const current = r ? r.id === opened?.id : !opened && newKind?.key === k.key;
                    const href = r ? `/automation?open=${r.id}` : `/automation?new=${k.key}`;
                    return (
                      <li key={r?.id ?? k.key} data-automation={k.key} data-on={r?.isActive ? "yes" : "no"} className={cx("flex items-start gap-3.5 px-4 py-3 first:rounded-t-lg last:rounded-b-lg", current && "bg-indigo-50")}>
                        <span className="pt-0.5">
                          <RuleSwitch action={switchAction.bind(null, k.key, r?.id ?? null, !r?.isActive)} on={!!r?.isActive} label={`${r?.name ?? k.title}: ${r?.isActive ? "on" : "off"}`} />
                        </span>
                        <Link href={href} className="group min-w-0 flex-1" aria-current={current ? "true" : undefined}>
                          <span className="block text-[0.875rem] font-semibold text-sd-title group-hover:text-indigo-700 group-hover:underline">{r?.name ?? k.title}</span>
                          <span className="block text-[0.8125rem] text-sd-text">{k.says(params)}</span>
                          <span className="block text-[0.8125rem] text-sd-muted">
                            To {toText(k, recipients)}
                            {r?.lastSentAt ? `. Last sent ${formatDateTime(r.lastSentAt)}` : ""}
                          </span>
                        </Link>
                      </li>
                    );
                  });
                })}
              </ul>
            </section>
          ))}
        </div>

        <div className={cx("xl:sticky xl:top-4", !showsPanel && "hidden xl:block")}>
          {showsPanel ? (
            <Link href="/automation" className="mb-2 inline-flex min-h-10 items-center text-[0.875rem] text-indigo-700 hover:underline xl:hidden">
              All automations
            </Link>
          ) : null}
          {kind ? (
            <AutomationEditor
              key={opened?.id ?? kind.key}
              kindKey={kind.key}
              id={opened?.id ?? null}
              name={opened?.name ?? kind.title}
              params={cleanParams(kind, opened?.params ?? {})}
              recipients={cleanRecipients(kind, opened?.recipients ?? kind.defaultRecipients)}
              people={(opened?.recipients ?? []).flatMap((r) => (r.startsWith("user:") && people.has(r.slice(5)) ? [people.get(r.slice(5))!] : []))}
              isOn={!!opened?.isActive}
              managementCount={management.length}
              saved={one(sp.saved) === "1"}
            />
          ) : picking ? (
            <div className="rounded-lg bg-white p-4 shadow-card">
              <h2 className="text-base font-semibold text-sd-title">New automation</h2>
              <p className="mt-0.5 text-[0.8125rem] text-sd-muted">Choose what it should watch. You can have the same one twice, for example AMC contracts to one person and O&amp;M to another.</p>
              <ul className="mt-3 space-y-1">
                {AUTOMATION_KINDS.map((k) => (
                  <li key={k.key}>
                    <Link href={`/automation?new=${k.key}`} className="block rounded px-2.5 py-2 hover:bg-slate-100">
                      <span className="block text-[0.875rem] font-semibold text-sd-title">{k.title}</span>
                      <span className="block text-[0.8125rem] text-sd-muted">{k.why}</span>
                    </Link>
                  </li>
                ))}
              </ul>
            </div>
          ) : (
            <div className="rounded-lg bg-white p-5 text-[0.875rem] text-sd-text shadow-card">
              <p className="font-semibold text-sd-title">Press an automation to see and change it</p>
              <p className="mt-1 text-sd-muted">You choose when it speaks, what it is about and who gets the mail. Before you switch it on, it tells you how many mails go to how many people, and shows you the mail.</p>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
