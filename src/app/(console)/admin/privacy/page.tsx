import Link from "next/link";
import { ActionForm } from "@/components/action-form";
import { Card, Checkbox, Field, Input, PageHeader, Textarea } from "@/components/ui";
import { requireAdmin } from "@/lib/auth/session";
import { piiFields } from "@/lib/privacy/anonymize-data";
import { acknowledgementCounts } from "@/lib/privacy/notice-data";
import { formatDateTime } from "@/lib/time";
import { getSetting } from "@/lib/settings";
import { saveNotice, savePrivacy } from "./actions";

/** Phase 252: Setup > Privacy settings, the reference's anonymizing of people. */
export default async function PrivacySettingsPage() {
  await requireAdmin("admin.users");
  const [{ anonymize }, { requestFields, userFields, questions }, notice, counts] = await Promise.all([getSetting("privacy"), piiFields(), getSetting("privacyNotice"), acknowledgementCounts()]);
  const none = requestFields.length + userFields.length + questions.length === 0;
  const inactive = (active: boolean) => (active ? "" : " (inactive)");

  return (
    <div className="max-w-3xl space-y-4">
      <PageHeader
        title="Privacy settings"
        description="Handle people's personal information as privacy rules such as the GDPR ask: when someone leaves and asks to be forgotten, anonymize them."
      />
      <Card className="space-y-2 p-4 text-sm text-slate-700">
        <p>Anonymizing a person, from their page under Technicians or Requesters:</p>
        <ul className="list-disc space-y-1 pl-5">
          <li>replaces their name with other text and their email address with one no mail reaches;</li>
          <li>clears their first and last name, phone, mobile, job title, employee ID, office, address, other mail address, description and SMS address, and they can no longer sign in;</li>
          <li>erases the fields ticked below, on the person and on every request they raised, history included;</li>
          <li>keeps everything else on those requests (conversations, notes, attachments and history) for audits.</li>
        </ul>
        <p className="text-slate-500">It cannot be undone. Mark a field as holding personally identifiable information (PII) on its own page first.</p>
      </Card>
      <ActionForm action={savePrivacy} className="space-y-4">
        <Checkbox name="anonymize" label="Show the option to anonymize a person's data" defaultChecked={anonymize} />
        <fieldset className="space-y-3 rounded-md border border-slate-200 p-3">
          <legend className="px-1 text-sm font-medium text-slate-700">Erase these PII fields when a person is anonymized</legend>
          {none ? (
            <p className="text-sm text-slate-500">
              No field holds PII yet. Mark one in <Link href="/admin/custom-fields" className="text-indigo-700 hover:underline">Additional request fields</Link>,{" "}
              <Link href="/admin/record-fields?module=USER" className="text-indigo-700 hover:underline">user fields</Link> or a service template&apos;s questions.
            </p>
          ) : null}
          {requestFields.length ? (
            <div className="space-y-1">
              <p className="text-xs font-semibold text-slate-500">Request fields</p>
              {requestFields.map((f) => (
                <Checkbox key={f.id} name="requestFieldIds" value={f.id} label={`${f.label}${inactive(f.isActive)}`} defaultChecked={f.eraseOnAnonymize} />
              ))}
            </div>
          ) : null}
          {userFields.length ? (
            <div className="space-y-1">
              <p className="text-xs font-semibold text-slate-500">User fields</p>
              {userFields.map((f) => (
                <Checkbox key={f.id} name="userFieldIds" value={f.id} label={`${f.label}${inactive(f.isActive)}`} defaultChecked={f.eraseOnAnonymize} />
              ))}
            </div>
          ) : null}
          {questions.length ? (
            <div className="space-y-1">
              <p className="text-xs font-semibold text-slate-500">Service request questions</p>
              {questions.map((q) => (
                <Checkbox key={q.ref} name="questionRefs" value={q.ref} label={`${q.template}: ${q.label}`} defaultChecked={q.erase} />
              ))}
            </div>
          ) : null}
        </fieldset>
      </ActionForm>

      {/* Phase 418: a notice people read and acknowledge once per version. */}
      <section aria-label="Privacy notice" className="space-y-3 border-t border-slate-200 pt-5">
        <h2 className="text-base font-semibold text-sd-title">Privacy notice</h2>
        <p className="text-sm text-slate-600">
          What you tell people about the personal information the desk keeps on them: what, why, for how long and whom to ask. While it is on, everyone who is asked reads it and ticks a box before they go on, once per
          version; the audit log keeps who did and when. Anyone can read it at{" "}
          <Link href="/privacy-notice" className="text-indigo-700 hover:underline">
            /privacy-notice
          </Link>
          , and the sign-in page links to it.
        </p>
        <p className="text-sm text-slate-700" data-testid="notice-state">
          {notice.version
            ? `Version ${notice.version}${notice.publishedAt ? `, published ${formatDateTime(new Date(notice.publishedAt))}` : ""}. ${notice.enabled ? `${counts.acknowledged} of ${counts.asked} people who are asked have acknowledged it.` : "It is off: nobody is asked."}`
            : "No notice has been written yet."}
        </p>
        <ActionForm action={saveNotice} submitLabel="Update the notice" className="space-y-3">
          <Checkbox name="enabled" label="Show the privacy notice and ask people to acknowledge it" defaultChecked={notice.enabled} />
          <Field label="Title" name="title">
            <Input name="title" defaultValue={notice.title} maxLength={120} />
          </Field>
          <Field label="Notice" name="text" hint="Plain text. Leave an empty line between paragraphs. Changing the words asks everyone again.">
            <Textarea name="text" rows={12} defaultValue={notice.text} maxLength={20000} />
          </Field>
          <fieldset className="space-y-1 rounded-md border border-slate-200 p-3">
            <legend className="px-1 text-sm font-medium text-slate-700">Who is asked to acknowledge it</legend>
            <Checkbox name="askTechnicians" label="Technicians" defaultChecked={notice.askTechnicians} />
            <Checkbox name="askRequesters" label="Requesters, in the portal" defaultChecked={notice.askRequesters} />
          </fieldset>
          <Checkbox name="askAgain" label="Ask everyone again, even though the words did not change" />
        </ActionForm>
      </section>
    </div>
  );
}
