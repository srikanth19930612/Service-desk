import { saveProfile } from "@/app/portal/actions";
import Link from "next/link";
import { requireUser, SESSION_COOKIE } from "@/lib/auth/session";
import { ActionForm, ConfirmButton, FieldError } from "@/components/action-form";
import { Checkbox, Field, Input, PageHeader, Select, Table, Td } from "@/components/ui";
import { appTimeZone, dateTimeFormatExample, formatDateTime } from "@/lib/time";
import { leaveDayDefaults } from "@/lib/leave";
import { ACCENTS, FONT_SIZES, NAV_BACKGROUNDS, NAV_STYLES, THEMES } from "@/lib/appearance";
import { NavTabsForm } from "@/components/nav-tabs-form";
import { parseNavLayout } from "@/lib/nav-tabs";
import { getSetting } from "@/lib/settings";
import { db } from "@/lib/db";
import { delegationRefusal } from "@/lib/delegation";
import { backupChoices, currentBackups } from "@/lib/requests/request-backup";
import { addDelegationAction, addMyBackupAction, addMyLeave, endDelegationAction, endMyBackupAction, removeMyLeave, removeMyPicture, saveAccessibility, saveAppearance, saveMyDateTimeFormat, saveMyPicture, saveMyTabs, saveMyTimeZone } from "./actions";
import { Avatar } from "@/components/avatar";
import { AVATAR_ACCEPT, avatarSrc } from "@/lib/avatar";
import { MESSAGE_DURATIONS, parseAccessibility, type Accessibility } from "@/lib/accessibility";
import { DATE_TIME_FORMATS } from "@/lib/date-format";
import { instanceSettings } from "@/lib/instance";
import { ChangePasswordForm } from "./change-password-form";
import { cookies } from "next/headers";
import { groupSecret } from "@/lib/auth/totp";
import { openSetup, qrDataUrl, requiredForUser, SETUP_COOKIE, setupConfirmed } from "@/lib/auth/two-factor";
import { canSealSecrets } from "@/lib/secret-box";
import { TwoFactorPanel } from "./two-factor-panel";
import { ENTRA_FAILURE_TEXT, type EntraFailure } from "@/lib/auth/entra";
import { entraOffered } from "@/lib/auth/entra-settings";

/** Phase 359: the Accessibility switches, as the form lists them. */
const ACCESS_OPTIONS: { name: Exclude<keyof Accessibility, "messages">; label: string; hint: string }[] = [
  { name: "underlineLinks", label: "Underline links", hint: "Links in text are always underlined, so they do not rely on colour alone." },
  { name: "strongFocus", label: "Stronger focus ring", hint: "A thicker outline, dark and light together, shows where the keyboard is." },
  { name: "moreContrast", label: "More contrast", hint: "Darker text and stronger borders in the light theme; brighter ones in the dark theme." },
  { name: "reduceMotion", label: "Reduce motion", hint: "No animations or sliding effects. A device set to reduce motion is followed whether or not this is ticked." },
  {
    name: "readingMask",
    label: "Reading mask",
    hint: "A band follows the pointer and the keyboard, and the rest of the page is dimmed, for reading line by line. Clicks and typing work as usual. Esc hides it; the Show reading mask button at the bottom of the page brings it back.",
  },
];

export default async function AccountPage({ searchParams }: PageProps<"/account">) {
  const user = await requireUser();
  // ?leave=yyyy-mm-dd: the availability chart's "Mark unavailability" on your own row.
  const sp = await searchParams;
  const leaveDay = leaveDayDefaults(sp.leave);
  const now = new Date();
  const isTechnician = user.userType === "TECHNICIAN";
  const [look, given, received, leave, types, org, navSetting, portalSettings, me] = await Promise.all([
    db.user.findUnique({ where: { id: user.id }, select: { uiTheme: true, uiAccent: true, uiFontSize: true, uiNav: true, uiNavBg: true, navTabs: true, accessibility: true } }),
    db.approvalDelegation.findMany({ where: { delegatorId: user.id, endsAt: { gt: now } }, orderBy: { startsAt: "asc" }, include: { delegate: { select: { name: true, email: true } } } }),
    db.approvalDelegation.findMany({ where: { delegateId: user.id, endsAt: { gt: now } }, orderBy: { startsAt: "asc" }, include: { delegator: { select: { name: true } } } }),
    isTechnician ? db.technicianUnavailability.findMany({ where: { userId: user.id, endsAt: { gt: now } }, orderBy: { startsAt: "asc" }, include: { type: { select: { name: true } } } }) : [],
    isTechnician ? db.unavailabilityType.findMany({ where: { isActive: true }, orderBy: [{ sortOrder: "asc" }, { name: "asc" }], select: { id: true, name: true } }) : [],
    getSetting("appearance"),
    getSetting("navigation"),
    getSetting("portal"),
    db.user.findUnique({ where: { id: user.id }, select: { phone: true, mobile: true, jobTitle: true, dateTimeFormat: true, timeZone: true } }),
  ]);
  const instance = await instanceSettings();
  const [delegationRules, delegationRefused, backups, backupPeople] = await Promise.all([
    getSetting("delegation"),
    delegationRefusal(user.userType),
    isTechnician ? currentBackups(user.id, now) : [],
    isTechnician ? backupChoices() : [],
  ]);
  // Phase 164: two-factor sign-in, and the secret being set up if the person started that.
  const [twoFactor, twoFactorRequired] = await Promise.all([
    db.user.findUniqueOrThrow({ where: { id: user.id }, select: { totpEnabledAt: true, recoveryCodes: true, passwordHash: true, entraOid: true } }),
    requiredForUser(user.id, user.userType),
  ]);
  // SEC-21: linking Microsoft sign-in, and the outcome of a link that just came back.
  const microsoftOffered = await entraOffered();
  const microsoftNote = typeof sp.microsoft === "string" ? sp.microsoft : null;
  const failureText = (code: unknown) => (typeof code === "string" && Object.hasOwn(ENTRA_FAILURE_TEXT, code) ? ENTRA_FAILURE_TEXT[code as EntraFailure] : null);
  const microsoftError = failureText(microsoftNote);
  const jar = await cookies();
  const sealedSetup = jar.get(SETUP_COOKIE)?.value;
  const setupSecret = twoFactor.totpEnabledAt ? null : openSetup(sealedSetup, user.id);
  const setup = setupSecret ? { qr: await qrDataUrl(setupSecret, user.email, instance.name), key: groupSecret(setupSecret) } : null;
  const orgDefault = (label: string) => ({ value: "", label: `Organisation default (${label})` });
  const access = parseAccessibility(look?.accessibility);
  const picture = avatarSrc(user);
  return (
    <>
      {/* First on the page, so the header bar reaches the edges of the content area. */}
      <PageHeader title="My account" />
      <div className="rounded-xl bg-white px-5 py-6 shadow-card md:px-7">
        <div className="max-w-3xl">
        <dl className="grid grid-cols-[8rem_1fr] gap-y-1 text-sm">
          <dt className="text-slate-500">Name</dt>
          <dd>{user.name}</dd>
          <dt className="text-slate-500">Email</dt>
          <dd>{user.email}</dd>
        </dl>
        {/* Phase 360: the person's own picture, shown in place of their initials. */}
        <h2 id="profile-picture" className="mt-8 mb-2 text-lg font-semibold">
          Profile picture
        </h2>
        <p className="mb-3 text-sm text-slate-600">Shown in a round frame in place of your initials, at the top of every page and beside your comments. Anyone signed in can see it.</p>
        <div className="flex flex-wrap items-start gap-4">
          <Avatar name={user.name} src={picture} className="h-20 w-20 bg-indigo-600 text-2xl font-bold text-white" />
          <div className="min-w-0 space-y-3">
            <ActionForm action={saveMyPicture} submitLabel={picture ? "Replace picture" : "Upload picture"} className="max-w-md space-y-3">
              <Field label={picture ? "New picture" : "Picture"} name="picture" id="profile-picture-file" hint="PNG, JPEG or WebP, 2 MB at most. It is shown as uploaded, cropped to a circle: a square picture fits best.">
                <input id="profile-picture-file" name="picture" type="file" accept={AVATAR_ACCEPT} className="block w-full text-sm" />
              </Field>
            </ActionForm>
            {picture ? (
              <div className="flex">
                <ConfirmButton action={removeMyPicture} label="Remove picture" variant="secondary" confirm="Remove your profile picture? Your initials show instead." />
              </div>
            ) : null}
          </div>
        </div>
        {portalSettings.allowProfileEdit ? (
          <>
            <h2 className="mt-8 mb-4 text-lg font-semibold">My details</h2>
            <ActionForm action={saveProfile} submitLabel="Save details" className="grid max-w-3xl gap-3 sm:grid-cols-3">
              <Field label="Phone" name="phone" id="profile-phone">
                <Input id="profile-phone" name="phone" defaultValue={me?.phone ?? ""} maxLength={50} />
              </Field>
              <Field label="Mobile" name="mobile" id="profile-mobile">
                <Input id="profile-mobile" name="mobile" defaultValue={me?.mobile ?? ""} maxLength={50} />
              </Field>
              <Field label="Job title" name="jobTitle" id="profile-job">
                <Input id="profile-job" name="jobTitle" defaultValue={me?.jobTitle ?? ""} maxLength={100} />
              </Field>
            </ActionForm>
          </>
        ) : null}
        <h2 className="mt-8 mb-4 text-lg font-semibold">Date and time format</h2>
        <ActionForm action={saveMyDateTimeFormat} submitLabel="Save format" className="max-w-md space-y-3">
          <Field label="My date and time format" name="dateTimeFormat" hint="How dates and times show on your pages, and in the mails sent to you alone.">
            <Select
              name="dateTimeFormat"
              defaultValue={me?.dateTimeFormat ?? ""}
              options={[
                { value: "", label: `Organisation's format (${dateTimeFormatExample(instance.dateTimeFormat, now)})` },
                ...DATE_TIME_FORMATS.map((f) => ({ value: f, label: dateTimeFormatExample(f, now) })),
              ]}
            />
          </Field>
        </ActionForm>
        <ActionForm action={saveMyTimeZone} submitLabel="Save time zone" className="mt-4 max-w-md space-y-3">
          <Field label="My time zone" name="timeZone" hint="The zone your pages show times in, and the one your date-and-time fields are read in. Working hours and schedules keep the organisation's or the site's zone.">
            <Select
              name="timeZone"
              defaultValue={me?.timeZone ?? ""}
              options={[{ value: "", label: `Organisation's zone (${appTimeZone()})` }, ...["UTC", ...Intl.supportedValuesOf("timeZone")].map((tz) => ({ value: tz, label: tz }))]}
            />
          </Field>
        </ActionForm>
        <h2 className="mt-8 mb-4 text-lg font-semibold">Appearance</h2>
        {org.allowPersonal ? (
          <ActionForm action={saveAppearance} submitLabel="Save appearance" className="max-w-md space-y-3">
            <Field label="Theme" name="uiTheme">
              <Select name="uiTheme" defaultValue={look?.uiTheme ?? ""} options={[orgDefault(THEMES[org.theme]), ...Object.entries(THEMES).map(([value, label]) => ({ value, label }))]} />
            </Field>
            <Field label="Accent colour" name="uiAccent">
              <Select name="uiAccent" defaultValue={look?.uiAccent ?? ""} options={[orgDefault(ACCENTS[org.accent]), ...Object.entries(ACCENTS).map(([value, label]) => ({ value, label }))]} />
            </Field>
            <Field label="Text size" name="uiFontSize">
              <Select name="uiFontSize" defaultValue={look?.uiFontSize ?? ""} options={[orgDefault(FONT_SIZES[org.fontSize]), ...Object.entries(FONT_SIZES).map(([value, label]) => ({ value, label }))]} />
            </Field>
            {isTechnician ? (
              <>
                <Field label="Navigation menu" name="uiNav">
                  <Select name="uiNav" defaultValue={look?.uiNav ?? ""} options={[orgDefault(NAV_STYLES[org.navStyle]), ...Object.entries(NAV_STYLES).map(([value, label]) => ({ value, label }))]} />
                </Field>
                <Field label="Navigation background" name="uiNavBg">
                  <Select name="uiNavBg" defaultValue={look?.uiNavBg ?? ""} options={[orgDefault(NAV_BACKGROUNDS[org.navBackground]), ...Object.entries(NAV_BACKGROUNDS).map(([value, label]) => ({ value, label }))]} />
                </Field>
              </>
            ) : null}
          </ActionForm>
        ) : (
          <p className="text-sm text-slate-600">Your organisation sets the theme, colour and text size for everyone.</p>
        )}
        {/* Phase 359: each person's own, whatever the organisation says about appearance. */}
        <h2 id="accessibility" className="mt-8 mb-2 text-lg font-semibold">
          Accessibility
        </h2>
        <p className="mb-3 text-sm text-slate-600">These options are yours alone. They apply on every page, wherever you sign in.</p>
        <ActionForm action={saveAccessibility} submitLabel="Save accessibility options" className="max-w-xl space-y-3">
          {ACCESS_OPTIONS.map((o) => (
            <div key={o.name}>
              <Checkbox name={o.name} defaultChecked={access[o.name]} aria-describedby={`access-${o.name}-hint`} label={o.label} />
              <p id={`access-${o.name}-hint`} className="mt-0.5 ml-6 text-xs text-sd-muted">
                {o.hint}
              </p>
            </div>
          ))}
          {isTechnician ? (
            <Field label="Message duration" name="messages" id="access-messages" hint="How long the short messages that go away by themselves stay on screen: on the Activities board and on a business view's map.">
              <Select id="access-messages" name="messages" defaultValue={access.messages} options={Object.entries(MESSAGE_DURATIONS).map(([value, label]) => ({ value, label }))} />
            </Field>
          ) : null}
        </ActionForm>
        {isTechnician && org.allowPersonal ? (
          <>
            <h2 className="mt-8 mb-2 text-lg font-semibold">Navigation tabs</h2>
            <p className="mb-3 text-sm text-slate-600">Choose the order of the tabs at the top and which ones go under More. Home and Requests always stay in view.</p>
            <NavTabsForm
              action={saveMyTabs}
              layout={parseNavLayout(look?.navTabs) ?? parseNavLayout(navSetting)}
              submitLabel="Save tabs"
              extra={
                look?.navTabs ? (
                  <label className="flex items-center gap-2 text-sm">
                    <input type="checkbox" name="reset" value="1" /> Go back to the organisation&apos;s tabs
                  </label>
                ) : null
              }
            />
          </>
        ) : null}

        <h2 className="mt-8 mb-2 text-lg font-semibold">Approval delegation</h2>
        <p className="mb-3 text-sm text-slate-600">
          While you are away, someone else can decide your request approvals and CAB votes.{" "}
          {delegationRules.originalApproverActs ? "You can still decide them yourself; the history shows who acted." : "While they cover for you, they decide them and you do not; the history shows who acted."}
        </p>
        {/* Phase 257: the Delegation settings say whether new delegations can be set up; existing ones can always be ended. */}
        {delegationRefused ? <p className="mb-3 text-sm text-amber-800">{delegationRefused}</p> : null}
        {given.length ? (
          <Table head={["Delegated to", "From", "Until", ""]}>
            {given.map((d) => (
              <tr key={d.id}>
                <Td>
                  {d.delegate.name} <span className="text-xs text-slate-500">{d.delegate.email}</span>
                </Td>
                <Td>{formatDateTime(d.startsAt)}</Td>
                <Td>{formatDateTime(d.endsAt)}</Td>
                <Td className="text-right">
                  <ConfirmButton action={endDelegationAction.bind(null, d.id)} label={d.startsAt > now ? "Remove" : "End now"} variant="ghost" />
                </Td>
              </tr>
            ))}
          </Table>
        ) : null}
        {delegationRefused ? null : (
        <ActionForm action={addDelegationAction} submitLabel="Delegate approvals" className="mt-3 grid max-w-3xl gap-3 sm:grid-cols-2">
          <Field label="Delegate to (email)" name="delegateEmail">
            <Input name="delegateEmail" type="email" autoComplete="off" />
            <FieldError name="delegateEmail" />
          </Field>
          <Field label="Reason (optional)" name="reason">
            <Input name="reason" maxLength={200} />
          </Field>
          <Field label="From" name="startsAt" id="delegation-from">
            <Input id="delegation-from" name="startsAt" type="datetime-local" />
            <FieldError name="startsAt" />
          </Field>
          <Field label="Until" name="endsAt" id="delegation-until">
            <Input id="delegation-until" name="endsAt" type="datetime-local" />
            <FieldError name="endsAt" />
          </Field>
        </ActionForm>
        )}
        {received.length ? (
          <div className="mt-4 text-sm">
            <h3 className="font-medium">Covering for</h3>
            <ul className="mt-1 list-inside list-disc text-slate-700">
              {received.map((d) => (
                <li key={d.id}>
                  {d.delegator.name}, {formatDateTime(d.startsAt)} – {formatDateTime(d.endsAt)}
                </li>
              ))}
            </ul>
            <Link href="/approvals" className="text-indigo-700 underline">
              Open my approvals
            </Link>
          </div>
        ) : null}

        {isTechnician ? (
          <>
            {/* Phase 259: a backup technician for my requests while I am away. */}
            <h2 className="mt-8 mb-2 text-lg font-semibold">Backup for my requests</h2>
            <p className="mb-3 text-sm text-slate-600">
              While you are away, requests given to you go to your backup instead, as Delegation is set (by created date, due date or when they are given). Your open requests already inside the period are handed over when you set it.
            </p>
            {backups.length ? (
              <Table head={["Backup", "From", "Until", ""]}>
                {backups.map((b) => (
                  <tr key={b.id}>
                    <Td>{b.backup.name}</Td>
                    <Td>{formatDateTime(b.startsAt)}</Td>
                    <Td>{formatDateTime(b.endsAt)}</Td>
                    <Td className="text-right">
                      <ConfirmButton action={endMyBackupAction.bind(null, b.id)} label={b.startsAt > now ? "Remove" : "End now"} variant="ghost" />
                    </Td>
                  </tr>
                ))}
              </Table>
            ) : null}
            {delegationRefused ? null : (
              <ActionForm action={addMyBackupAction} submitLabel="Set backup" className="mt-3 grid max-w-3xl gap-3 sm:grid-cols-2">
                <Field label="Backup technician" name="backupId" id="backup-tech">
                  <Select id="backup-tech" name="backupId" options={backupPeople.filter((p) => p.id !== user.id).map((p) => ({ value: p.id, label: p.name }))} placeholder="— Choose —" />
                  <FieldError name="backupId" />
                </Field>
                <Field label="Reason for the backup (optional)" name="reason" id="backup-reason">
                  <Input id="backup-reason" name="reason" maxLength={200} />
                </Field>
                <Field label="Backup from" name="startsAt" id="backup-from">
                  <Input id="backup-from" name="startsAt" type="datetime-local" />
                  <FieldError name="startsAt" />
                </Field>
                <Field label="Backup until" name="endsAt" id="backup-until">
                  <Input id="backup-until" name="endsAt" type="datetime-local" />
                  <FieldError name="endsAt" />
                </Field>
              </ActionForm>
            )}
            <h2 id="my-leave" className="mt-8 mb-2 text-lg font-semibold">My leave</h2>
            <p className="mb-3 text-sm text-slate-600">Auto-assign skips you while you are away, and the scheduler shows it.</p>
            {leave.length ? (
              <Table head={["Type", "From", "Until", "Reason", ""]}>
                {leave.map((e) => (
                  <tr key={e.id}>
                    <Td>{e.type?.name ?? ""}</Td>
                    <Td>{formatDateTime(e.startsAt)}</Td>
                    <Td>{formatDateTime(e.endsAt)}</Td>
                    <Td>{e.reason ?? ""}</Td>
                    <Td className="text-right">
                      <ConfirmButton action={removeMyLeave.bind(null, e.id)} label="Remove" variant="ghost" />
                    </Td>
                  </tr>
                ))}
              </Table>
            ) : null}
            <ActionForm action={addMyLeave} submitLabel="Add leave" className="mt-3 grid max-w-3xl gap-3 sm:grid-cols-2">
              <Field label="Type" name="typeId" id="leave-type">
                <Select id="leave-type" name="typeId" options={types.map((t) => ({ value: t.id, label: t.name }))} placeholder="— None —" />
                <FieldError name="typeId" />
              </Field>
              <Field label="Reason (optional)" name="reason" id="leave-reason">
                <Input id="leave-reason" name="reason" maxLength={200} />
              </Field>
              <Field label="Away from" name="startsAt" id="leave-from">
                <Input id="leave-from" name="startsAt" type="datetime-local" defaultValue={leaveDay?.startsAt} />
                <FieldError name="startsAt" />
              </Field>
              <Field label="Back on" name="endsAt" id="leave-until">
                <Input id="leave-until" name="endsAt" type="datetime-local" defaultValue={leaveDay?.endsAt} />
                <FieldError name="endsAt" />
              </Field>
            </ActionForm>
          </>
        ) : null}

        <h2 className="mt-8 mb-4 text-lg font-semibold">Change password</h2>
        <ChangePasswordForm />

        <h2 id="two-factor" className="mt-8 mb-4 text-lg font-semibold">
          Two-factor sign-in
        </h2>
        <TwoFactorPanel
          enabledAt={twoFactor.totpEnabledAt ? formatDateTime(twoFactor.totpEnabledAt) : null}
          codesLeft={twoFactor.recoveryCodes.length}
          required={twoFactorRequired}
          setup={setup}
          canSeal={canSealSecrets()}
          hasPassword={Boolean(twoFactor.passwordHash)}
          account={`${user.name} (${user.email})`}
          microsoft={microsoftOffered && Boolean(twoFactor.entraOid)}
          confirmed={setupConfirmed(sealedSetup, user.id, jar.get(SESSION_COOKIE)?.value)}
          confirmError={failureText(sp.confirm)}
        />

        {microsoftOffered || twoFactor.entraOid ? (
          <>
            <h2 id="microsoft" className="mt-8 mb-4 text-lg font-semibold">
              Sign in with Microsoft
            </h2>
            {microsoftError ? (
              <p role="alert" className="mb-3 max-w-xl rounded-md bg-red-50 px-3 py-2 text-sm text-red-700">
                {microsoftError}
              </p>
            ) : null}
            {twoFactor.entraOid ? (
              <p role={microsoftNote === "linked" ? "status" : undefined} className="max-w-xl text-sm text-slate-600">
                Your account is linked to a Microsoft account: Sign in with Microsoft opens it. To link another one, ask your administrator.
              </p>
            ) : (
              <>
                <p className="mb-3 max-w-xl text-sm text-slate-600">
                  Link your Microsoft work account to sign in with it. You go to Microsoft to sign in there, then come back here. Technician and administrator accounts are linked only this way, never by user name alone.
                </p>
                {/* A plain link, like the sign-in button: the jump to Microsoft is a redirect of a GET. */}
                <a href="/auth/entra/link" className="inline-flex items-center rounded-md border border-slate-300 bg-white px-3 py-2 text-sm font-medium text-slate-800 hover:bg-slate-50">
                  Link my Microsoft account
                </a>
              </>
            )}
          </>
        ) : null}
        </div>
      </div>
    </>
  );
}
