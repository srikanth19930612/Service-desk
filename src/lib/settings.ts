// Typed, admin-editable instance settings stored in the Setting table.
// Each key has a zod schema with defaults, so missing or partial rows are always safe.
import * as z from "zod";
import type { Prisma } from "@/generated/prisma/client";
import { db } from "@/lib/db";
import { CriteriaSchema } from "@/lib/requests/criteria";
import { DATE_TIME_FORMATS } from "@/lib/date-format";
import { PEOPLE_SCOPE_KEYS } from "@/lib/portal-scope";
import { alertLevelsSchema } from "@/lib/dashboards/insights";
import { SyncDetailsSchema } from "@/lib/auth/entra-details";

const statusKey = z.enum(["open", "in_progress", "on_hold", "resolved", "closed", "canceled"]);

/** A list of ids from checkboxes or a multi-select (one value arrives as a plain string). */
const idList = z.preprocess(
  (v) => (v === undefined || v === null ? undefined : (Array.isArray(v) ? v : [v]).filter((x) => typeof x === "string" && x !== "")),
  z.array(z.string().max(100)).max(100).default([]),
);

/** Servers saved before Microsoft 365 came (Phase 159) have no kind: they are SMTP and IMAP. */
const withKind = (kind: string) => (v: unknown) => (v && typeof v === "object" && !Array.isArray(v) && !("kind" in v) ? { ...v, kind } : v);
const SmtpServer = z.object({
  kind: z.literal("smtp"),
  host: z.string().min(1).max(253),
  port: z.number().int().min(1).max(65535),
  security: z.enum(["none", "starttls", "ssl"]),
  user: z.string().max(254).default(""),
  password: z.string().max(2000).default(""),
  address: z.email(),
});
const ImapServer = z.object({
  kind: z.literal("imap"),
  host: z.string().min(1).max(253),
  port: z.number().int().min(1).max(65535),
  security: z.enum(["none", "starttls", "ssl"]),
  user: z.string().min(1).max(254),
  password: z.string().max(2000).default(""),
  mailbox: z.string().min(1).max(100).default("INBOX"),
});
/** Microsoft 365 through Microsoft Graph, signed in as an app registered in Entra (client credentials). */
const GraphServer = z.object({
  kind: z.literal("graph"),
  cloud: z.enum(["global"]).default("global"),
  tenant: z.string().min(1).max(100),
  clientId: z.string().min(1).max(100),
  /** Sealed with SETTINGS_SECRET_KEY. */
  secret: z.string().min(1).max(4000),
  mailbox: z.email(),
});

export const SETTINGS = {
  requests: z.object({
    incidentPrefix: z.string().max(10).default("INC-"),
    servicePrefix: z.string().max(10).default("SR-"),
    /** Phase 448: every mail about a request keeps one subject, so mail programs show them as one conversation. */
    oneMailThread: z.boolean().default(true),
    /** Let technicians pick a priority other than the impact x urgency matrix result. */
    allowPriorityOverride: z.boolean().default(true),
    /** A public note from a technician counts as the first response. */
    firstResponseOnPublicNote: z.boolean().default(true),
    /** A technician's reply from an email client counts as the first response. */
    firstResponseOnEmailReply: z.boolean().default(true),
    /** Notes are visible to the requester by default. */
    notePublicByDefault: z.boolean().default(false),
    /** New notes email the assigned technician by default (the box can be unticked per note). */
    noteEmailTechnician: z.boolean().default(true),
    /** Phase 445: a Speak button on replies and notes; the technician's browser types the words. */
    voiceTyping: z.boolean().default(true),
    /** "Quick incident" for technicians: a short incident form in the New menu (Alt+Q). */
    quickIncident: z.boolean().default(false),
    /** Technicians appear in the requester list of the request form (the reference's default). */
    technicianRequesters: z.boolean().default(true),
    /**
     * Who decides whether a technician is available (auto-assign skips unavailable ones): the
     * technician's own mark, the system from leave, or the system with the technician's mark
     * taking over when set.
     */
    availabilityMode: z.enum(["TECHNICIAN", "SYSTEM", "BOTH"]).default("SYSTEM"),
    /**
     * Service requests' SLA: matched by conditions (as before), the one the person picks on the
     * form, or both (the pick, else the conditions); with both, a condition match can win.
     */
    srSlaMode: z.enum(["CONDITION", "USER", "BOTH"]).default("CONDITION"),
    srSlaConditionWins: z.boolean().default(false),
    /** Properties can be changed in place on the request page (otherwise only through Edit). */
    spotEdit: z.boolean().default(true),
    /** A request opens on its Conversations tab (otherwise on Details). */
    openOnConversations: z.boolean().default(true),
    /** Requester reply to a request in an on-hold status moves it to this status (null = no change). */
    onHoldReplyStatus: statusKey.nullable().default("open"),
    /** ...when it is in one of these on-hold statuses (ids; empty = any on-hold status). */
    onHoldReplyStatusIds: idList,
    /** A technician's email reply moves an on-hold request too. */
    onHoldTechnicianReply: z.boolean().default(false),
    /**
     * A reply to a completed request in one of `reopenFromStatusIds`: reopen it always, reopen
     * it within `reopenWithinHours` of its closing (a later reply raises a new request linked to
     * it), keep it as a conversation (the technician is told), or raise a new request. The stored
     * word stays WITHIN_DAYS, so settings saved before Phase 439 still read.
     */
    reopenMode: z.enum(["ALWAYS", "WITHIN_DAYS", "CONVERSATION", "NEW_REQUEST"]).default("WITHIN_DAYS"),
    /** Phase 439: hours, counted from the closing. Settings saved in days are read as hours (see upgraded). */
    reopenWithinHours: z.number().int().min(0).max(2160).default(24),
    reopenStatus: statusKey.default("open"),
    /** Completed statuses the reopen mode covers (ids; empty = any completed status but Canceled). */
    reopenFromStatusIds: idList,
    /** Replies to the other completed statuses: reopen, or keep them quietly on the request. */
    reopenOtherMode: z.enum(["REOPEN", "CONVERSATION"]).default("CONVERSATION"),
    reopenOtherStatus: statusKey.default("open"),
    /** A technician's email reply to a completed request reopens it as a requester's would. */
    technicianEmailReopen: z.boolean().default(false),
    /** Create requests from emails sent by addresses we do not know. */
    acceptUnknownSenders: z.boolean().default(true),
    /** Turn incoming email into new requests (replies are always threaded). */
    createFromEmail: z.boolean().default(true),
    /**
     * Email commands: technicians set fields from email with `@@Field=Value@@` lines when the
     * subject carries the marker. Off by default: email senders can be forged, so only turn it
     * on when the mailbox rejects mail that fails sender checks (SPF / DKIM / DMARC).
     */
    emailCommands: z.boolean().default(false),
    emailCommandMarker: z.string().trim().min(2).max(20).default("##"),
    emailCommandDelimiter: z.string().trim().min(1).max(5).default("@@"),
    /** Ask for a reason when a person changes a request's status: never, to an on-hold status, or always. */
    statusChangeReason: z.enum(["NONE", "ON_HOLD", "ANY"]).default("NONE"),
    /** The reason must be given (otherwise the box is offered but may stay empty). */
    statusReasonRequired: z.boolean().default(false),
    /** No time can be logged on closed requests, problems, changes or releases. */
    blockWorklogOnClosed: z.boolean().default(false),
    /** The worklog timer counts clock time; off: only the site's operational hours. */
    worklogIncludeNonOperational: z.boolean().default(true),
    /** Opening a request as its technician starts their worklog timer. */
    worklogAutoStart: z.boolean().default(false),
  }),
  closure: z.object({
    requireResolution: z.boolean().default(true),
    requireClosureCode: z.boolean().default(false),
    requireCategory: z.boolean().default(false),
    requireTasksClosed: z.boolean().default(true),
    /** Close resolved requests automatically after N days without a requester reply (0 = never). */
    autoCloseResolvedAfterDays: z.number().int().min(0).max(90).default(3),
    /** Move completed requests to the archive this many days after closing (0 = never). */
    archiveClosedAfterDays: z.number().int().min(0).max(3650).default(0),
    /** Count the days from the close (default) or from when the request was raised. */
    archiveBy: z.enum(["closed", "created"]).default("closed"),
    /** Only requests in these completed statuses are archived (ids; empty = every completed status). */
    archiveStatusIds: idList,
    /** Requests from these templates are never archived. */
    archiveExcludeTemplateIds: idList,
    /** Requests matching these conditions are never archived (the reference's "Exclude requests"). */
    archiveExcludeCriteria: CriteriaSchema.default({ match: "all", conditions: [] }),
  }),
  approvals: z.object({
    requireComments: z.boolean().default(false),
    /** Status while waiting for approval (pauses SLA if that status stops the timer). */
    pendingStatus: statusKey.nullable().default("on_hold"),
    approvedStatus: statusKey.nullable().default("open"),
    rejectedStatus: statusKey.nullable().default("closed"),
    /** Tell the other approvers of a stage when one of them acts. */
    notifyOtherApprovers: z.boolean().default(false),
    /** Approve automatically when the approver is the request's requester / technician. */
    autoApproveRequester: z.boolean().default(false),
    autoApproveTechnician: z.boolean().default(false),
    /** Approve automatically when the same person approved an earlier stage of this request. */
    autoApproveEarlier: z.boolean().default(false),
    /** Ask a service request's template approvers again after its resources (answers) change. */
    restartOnResourceUpdate: z.boolean().default(false),
    /**
     * Phase 251, the reference's Approval Reminder Settings: once an approver has taken no action
     * for more than `reminderWaitDays` operational days, remind them on `reminderDays` consecutive
     * operational days (0: no reminders) at reminderHour:reminderMinute, in the request site's time.
     */
    reminderDays: z.number().int().min(0).max(9).default(0),
    reminderWaitDays: z.number().int().min(1).max(9).default(1),
    reminderHour: z.number().int().min(0).max(23).default(9),
    reminderMinute: z.union([z.literal(0), z.literal(15), z.literal(30), z.literal(45)]).default(0),
  }),
  portal: z.object({
    /** Requesters may close their own resolved requests. */
    allowClose: z.boolean().default(true),
    /** Requesters may cancel open requests. */
    allowCancel: z.boolean().default(true),
    /** Requesters see approval progress on their requests. */
    showApprovals: z.boolean().default(true),
    /** Requesters may raise requests for colleagues in their department. */
    allowOnBehalf: z.boolean().default(false),
    /** Show service costs in the catalog. */
    showCosts: z.boolean().default(false),
    /**
     * Requesters can read (not act on) requests raised in their own department. Internal notes
     * and their files stay hidden. Off by default: it widens who sees what.
     */
    showDepartmentRequests: z.boolean().default(false),
    welcomeText: z.string().max(500).default("How can we help you?"),
    /** Phase 339: the name in the portal's top bar (blank: the instance name, Setup > Instance settings). */
    title: z.string().trim().max(80).default(""),
    /**
     * Who a requester may raise requests for (when allowOnBehalf is on). Phase 254: the reference's
     * six choices, requesters or users (technicians too) in the same department, site or anywhere;
     * the plain values mean users, as before.
     */
    onBehalfScope: z.enum(PEOPLE_SCOPE_KEYS).default("department"),
    /** "direct": the requester cancels; "request": the requester asks the technician to. */
    cancelMode: z.enum(["direct", "request"]).default("direct"),
    /**
     * Phase 399: requesters may escalate their own open requests (the portal's Escalate, with a
     * reason). It goes to the assigned technician's manager (their Reporting to) when
     * escalateToManager is on, and to the escalation contacts below: technicians and a technician
     * group. With nobody there, to the request's technician, else its group (lib/requests/escalations.ts).
     */
    allowEscalate: z.boolean().default(true),
    escalateToManager: z.boolean().default(true),
    /** Phase 447: the request is assigned to that manager too, so it moves up with the escalation. */
    escalateTransfer: z.boolean().default(true),
    escalationUserIds: z.preprocess(
      (v) => (v === undefined ? undefined : (Array.isArray(v) ? v : [v]).filter((x) => x !== "")),
      z.array(z.string().min(1).max(64)).max(50).default([]),
    ),
    escalationGroupId: z.string().max(64).default(""),
    /** Requesters editing the subject and description of their own open requests. */
    editOwn: z.enum(["none", "incident", "service", "both"]).default("none"),
    /** Hide the default template from the portal catalog. */
    hideDefaultTemplate: z.boolean().default(false),
    /** Requests raised by email get the requester's assets linked automatically. */
    emailAssets: z.boolean().default(false),
    /** Requesters can set reminders on their own requests. */
    requesterReminders: z.boolean().default(false),
    /** Requesters can add people to keep informed when they reply, chosen from this scope. */
    allowRecipients: z.boolean().default(false),
    recipientScope: z.enum(PEOPLE_SCOPE_KEYS).default("department"),
    /** Show the service cost to approvers on their approvals page. */
    showCostsToApprovers: z.boolean().default(false),
    /** What portal search looks in. */
    searchModules: z.preprocess(
      (v) => (v === undefined ? undefined : (Array.isArray(v) ? v : [v]).filter((x) => x !== "")),
      z.array(z.enum(["announcements", "solutions", "templates", "requests"])).default(["announcements", "solutions", "templates", "requests"]),
    ),
    /** People can change their own phone, mobile and job title on My account. */
    allowProfileEdit: z.boolean().default(false),
    /**
     * Portal tabs shown beside Home (the reference's requester navigation settings). Phase 358:
     * "dashboard" is a tab too, and is not among the defaults: a list saved before it has no such
     * key and reads as off, so it is off on every desk until an administrator ticks it.
     * Phase 364: "changes" likewise; ticked, the tab still shows only to people who may raise
     * changes in the portal or have raised one (lib/portal-changes.ts). Phase 365: "projects"
     * likewise; ticked, the tab shows only to requesters who are an active member of a project
     * (lib/portal-projects.ts). Phase 501: "contracts" likewise; ticked, a customer's service
     * contracts and visits open to the people who read all of that customer's requests, and unticked
     * they open to nobody, by their address either (lib/portal-contracts.ts).
     */
    navTabs: z.preprocess(
      (v) => (v === undefined ? undefined : (Array.isArray(v) ? v : [v]).filter((x) => x !== "")),
      z
        .array(z.enum(["dashboard", "catalog", "requests", "changes", "projects", "contracts", "assets", "solutions", "announcements", "reminders", "approvals"]))
        .default(["catalog", "requests", "assets", "solutions", "announcements", "reminders", "approvals"]),
    ),
    /** Extra links in the portal bar, one per line as "Label | https://…". */
    navLinks: z.string().max(2000).default(""),
    /**
     * Phase 503: the desk's own words where the portal had fixed ones. Blank: the standard words
     * (PORTAL_WORDS in lib/portal-words.ts).
     */
    signInText: z.string().trim().max(200).default(""),
    issueQuestion: z.string().trim().max(60).default(""),
    issueLabel: z.string().trim().max(40).default(""),
    serviceQuestion: z.string().trim().max(60).default(""),
    serviceLabel: z.string().trim().max(40).default(""),
    knowledgeQuestion: z.string().trim().max(60).default(""),
    knowledgeLabel: z.string().trim().max(40).default(""),
    devicesQuestion: z.string().trim().max(60).default(""),
    devicesLabel: z.string().trim().max(40).default(""),
    thanksText: z.string().trim().max(300).default(""),
    /** Text under every portal page (empty: no footer). */
    footerText: z.string().max(500).default(""),
    /** Footer links, one per line as "Label | https://…". */
    footerLinks: z.string().max(2000).default(""),
  }),
  /**
   * Phase 503: files people attach (Setup > Sign-in and file rules). Never beyond what the server
   * takes in one go; program and web page files stay refused whatever is written here.
   */
  fileRules: z
    .object({
      maxFiles: z.number().int().min(1).max(20).default(10),
      maxFileMb: z.number().int().min(1).max(25).default(10),
      maxTotalMb: z.number().int().min(1).max(25).default(25),
      alsoBlocked: z
        .string()
        .trim()
        .max(300)
        .regex(/^(\.?[A-Za-z0-9]{1,10}([\s,;]+|$))*$/, { error: "Write file endings like zip, rar, separated by commas." })
        .default(""),
    }),
  /**
   * Phase 503: how long a sign-in lasts and how long a password is. Only ever as strict as before or
   * stricter for passwords; a sign-in ends after a day without activity and after two weeks at most.
   */
  signInRules: z.object({
    idleHours: z.number().int().min(1).max(24).default(12),
    maxDays: z.number().int().min(1).max(14).default(7),
    minPassword: z.number().int().min(12).max(64).default(12),
  }),
  /** Phase 345: live chat in the portal (Setup › Live chat). Off by default; chat sends no email. */
  chat: z.object({
    enabled: z.boolean().default(false),
    /** Where the portal's chat button sits: a floating button, or a link in the footer. */
    placement: z.enum(["docked", "footer"]).default("docked"),
    /** The technicians who answer chats. */
    representativeIds: z.array(z.string()).max(500).default([]),
    /** Technician groups requesters choose between; empty: every representative sees every chat. */
    groupIds: z.array(z.string()).max(100).default([]),
  }),
  solutions: z.object({
    /** New and changed articles need approval before they are published. */
    requireApproval: z.boolean().default(true),
    /** Review date set on new articles, in months (0 = none). */
    reviewMonths: z.number().int().min(0).max(60).default(12),
    /** Requesters can search published public articles in the portal. */
    portalSearch: z.boolean().default(true),
    /** Approvers may publish and approve their own articles without another approver. */
    approveOwn: z.boolean().default(true),
    /** Suggest matching solutions while a subject is typed on the new request forms. */
    suggestOnRequestForm: z.boolean().default(true),
    /** Shown before solution numbers ("SOL-4"): letters and digits, with an optional hyphen. */
    prefix: z
      .string()
      .trim()
      .regex(/^[A-Za-z0-9]{1,8}-?$/, { error: "Letters and digits (at most 8), with an optional hyphen at the end." })
      .default("SOL-"),
    /** Technicians' suggested solutions and resolution picks list approved solutions only. */
    approvedOnlySuggestions: z.boolean().default(true),
    /** Requesters may add and edit their own comments on the articles they can read. */
    requesterComments: z.boolean().default(true),
    /** Each published state is kept as a numbered version that can be compared and restored. */
    versioning: z.boolean().default(true),
  }),
  survey: z.object({
    enabled: z.boolean().default(false),
    /**
     * When to send (the reference's Survey scheduling): every request completed, every Nth
     * request completed across the desk, or every Nth completed request of a requester (the
     * only way before Phase 131, so the default).
     */
    schedule: z.enum(["EVERY", "NTH_ALL", "NTH_REQUESTER"]).default("NTH_REQUESTER"),
    /** Phase 451: at which moment: once the request is closed, or already when it is resolved. */
    sendWhen: z.enum(["CLOSED", "RESOLVED"]).default("CLOSED"),
    /** The N of the two counted schedules (1 = every request). */
    everyNth: z.number().int().min(1).max(100).default(1),
    /** Days the survey link stays valid. */
    validDays: z.number().int().min(1).max(90).default(14),
    /** The reference's Welcome Message, shown when the survey opens. */
    intro: z.string().max(1000).default("Please tell us how we did with your request. It takes under a minute."),
    /** The reference's Success Message, shown once the answers are sent. */
    thanks: z.string().max(1000).default("Thank you for your feedback."),
    /** Phase 256, the reference's Thanks Message: shown just above the Send button (blank: none). */
    beforeSend: z.string().max(1000).default(""),
    /** Phase 256, the reference's Failure Message: for someone who already answered (blank: the standard text). */
    failure: z.string().max(1000).default("Thanks, we already have your answers for this request."),
  }),
  /** Instance settings (Setup > Instance settings); saved by their own page, logo included. */
  instance: z.object({
    name: z.string().trim().min(1).max(80).default("SVNT Service Desk"),
    description: z.string().max(500).default(""),
    startOfWeek: z.enum(["MONDAY", "SATURDAY", "SUNDAY"]).default("MONDAY"),
    /** How dates and times show everywhere (see date-format.ts); "default" is the usual form. */
    dateTimeFormat: z.enum(DATE_TIME_FORMATS).default("default"),
    /** The uploaded logo (a checked image type), or none. */
    logo: z.object({ storageKey: z.string(), mimeType: z.string() }).nullable().default(null),
  }),
  /**
   * The request details page layout everyone starts with (see request-layout.ts; null is the
   * standard page), and whether technicians may arrange their own.
   */
  requestLayout: z.object({
    layout: z.unknown().default(null),
    allowPersonal: z.boolean().default(true),
  }),
  /**
   * The portal's request page (see portal-request-page.ts; null is the standard page): the
   * properties requesters see and the Requester details card. Saved on its own.
   */
  portalRequestPage: z.object({
    layout: z.unknown().default(null),
  }),
  /**
   * How report results look (the reference's Report settings): column widths in pixels,
   * links, the text for empty values and the date formats (reference symbols; checked when
   * saved, see reports/format.ts). Saved apart from every other settings form.
   */
  reports: z.object({
    smallText: z.number().int().min(20).max(1000).default(130),
    largeText: z.number().int().min(20).max(1000).default(190),
    date: z.number().int().min(20).max(1000).default(100),
    number: z.number().int().min(20).max(1000).default(80),
    disableLinks: z.boolean().default(false),
    emptyValue: z.string().trim().max(40).default("Not Assigned"),
    cellWidth: z.number().int().min(20).max(500).default(90),
    cellHeight: z.number().int().min(10).max(200).default(30),
    dateFormat: z.string().trim().min(1).max(60).default("MM-dd-yyyy HH:mm"),
    groupDateFormat: z.string().trim().min(1).max(60).default("MM-dd-yyyy"),
    /** Printed reports (Print preview): text size, the title over every page, a page per group. */
    fontSize: z.number().int().min(6).max(24).default(10),
    titleOnEveryPage: z.boolean().default(false),
    onePerPage: z.boolean().default(false),
  }),
  /**
   * Mail server settings that live in the app (the server itself is in the server
   * configuration): the name replies are sent with, the Reply-To address, and the desk's
   * other support addresses.
   */
  mail: z.object({
    /** The sender name on outgoing mail; empty keeps the name in SMTP_FROM. */
    replyBackName: z.string().trim().max(80).regex(/^[^\r\n"<>]*$/, "No quotes, angle brackets or line breaks.").default(""),
    /** Replies go to this address (one of the mail addresses); none means the sender address. */
    replyTo: z.email().nullable().default(null),
    /** More addresses that deliver to the support mailbox (forwarded or aliased to it). */
    addresses: z.array(z.email()).max(20).default([]),
    /**
     * Phase 161: received mail is checked against the receiving server's Authentication-Results
     * (DMARC, DKIM, SPF). "failed" refuses mail found forged, "unverified" accepts only mail that
     * passed, "off" trusts the From line as before.
     */
    senderCheck: z.enum(["failed", "unverified", "off"]).default("failed"),
    /** The authserv-id of the receiving server whose results count (empty: the top header). */
    trustedAuthServer: z.string().trim().max(200).regex(/^[^\s;]*$/, "One server name, without spaces.").default(""),
    /**
     * Phase 338: automatic senders whose mail still becomes requests, such as a monitoring
     * system's alerts from noreply@. A full address, or "@domain" for every address there. The
     * desk never emails them back.
     */
    automatedSenders: z.array(z.string().trim().toLowerCase().regex(/^([^\s@]+)?@[^\s@]+\.[^\s@]+$/, "An address, or @domain.")).max(50).default([]),
  }),
  /**
   * Phase 162: signing in with Microsoft Entra ID (Setup > Sign in with Microsoft). One tenant,
   * by its GUID; the client secret is sealed with SETTINGS_SECRET_KEY and never leaves the server.
   */
  entraSignIn: z.object({
    enabled: z.boolean().default(false),
    tenant: z.string().default(""),
    clientId: z.string().default(""),
    secret: z.string().nullable().default(null),
    /** Make a requester account for someone of the tenant who has none (never a technician). */
    createUsers: z.boolean().default(false),
    /** Who may still sign in with a password: everyone, or only those with Setup rights. */
    passwordSignIn: z.enum(["everyone", "admins"]).default("everyone"),
  }),
  /**
   * Phase 163: people synced from Microsoft Entra ID with the sign-in app's credentials. groupId
   * limits the sync to one group's members (nested groups too); empty means the whole tenant.
   */
  entraSync: z.object({
    daily: z.boolean().default(false),
    groupId: z.string().default(""),
    // Off at first: a first run with no group would add every member of the tenant.
    createUsers: z.boolean().default(false),
    updateProfiles: z.boolean().default(true),
    turnOffLeavers: z.boolean().default(false),
    // Phase 480. All off at first: managers decide who approves and who gets escalations, so an
    // administrator looks at the preview before a nightly run fills them in.
    /** Fill in Reports to from the directory's manager. */
    managers: z.boolean().default(false),
    /** Make a department the directory names and the desk does not have. */
    createDepartments: z.boolean().default(false),
    /** Give a requester without a site the site that has their office's name. */
    sites: z.boolean().default(false),
  }),
  /**
   * Phase 164: who must use two-factor sign-in (a code from an authenticator app after the
   * password). Sign-in with Microsoft is not asked: Microsoft's own multifactor rules apply there.
   */
  twoFactor: z.object({
    required: z.enum(["none", "admins", "technicians", "everyone"]).default("none"),
  }),
  /**
   * Phase 257, the reference's Setup > Automation > Delegation: whether approvals can be delegated
   * at all, who may set up their own, and whether the approver may still decide while delegated.
   * The defaults keep how delegation worked before.
   */
  delegation: z.object({
    enabled: z.boolean().default(true),
    technicians: z.boolean().default(true),
    requesters: z.boolean().default(true),
    originalApproverActs: z.boolean().default(true),
    /**
     * Phase 258, the reference's Delegate Request Ownership: a request whose technician is on leave
     * on the date chosen (the request's created date, due date, or when it is assigned) is moved to
     * unassigned. "none" (the default) leaves it.
     */
    requestOwnership: z.enum(["none", "unassign"]).default("none"),
    requestBasedOn: z.enum(["created", "due", "assignment"]).default("created"),
    /**
     * Phase 260, the reference's Delegate Approvals: "orgRole" lets the holder of this organization
     * role (for the approver's own site or department) act for an approver on leave who has no
     * delegation of their own. "none" (the default) leaves their approvals waiting.
     */
    approvals: z.enum(["none", "orgRole"]).default("none"),
    approvalsRoleId: z.string().nullable().default(null),
    /** Phase 261, the reference's "Enable ad-hoc delegations for approvals": an approver hands one request approval to someone. Off by default. */
    adHoc: z.boolean().default(false),
  }),
  /**
   * Phase 255, the reference's Maintenance Management > Configuration > Maintenance ID Settings:
   * the prefix of each kind's schedule IDs (RQM-2, CHM-1, TKM-1 by default).
   */
  maintenance: z.object({
    requestPrefix: z.string().trim().max(10).default("RQM-"),
    changePrefix: z.string().trim().max(10).default("CHM-"),
    taskPrefix: z.string().trim().max(10).default("TKM-"),
  }),
  /**
   * Phase 252, the reference's Privacy Settings: offer "Anonymize" on a person (their name
   * replaced, their personal details and the PII fields marked for erasing removed). Off by default.
   */
  privacy: z.object({
    anonymize: z.boolean().default(false),
  }),
  /**
   * Phase 418: a privacy notice people read and acknowledge once per version (Setup > Privacy
   * settings). Off by default. `version` goes up when the text changes or everyone is asked again.
   */
  privacyNotice: z.object({
    enabled: z.boolean().default(false),
    title: z.string().trim().min(1).max(120).default("Privacy notice"),
    text: z.string().max(20_000).default(""),
    version: z.number().int().min(0).default(0),
    publishedAt: z.string().nullable().default(null),
    askTechnicians: z.boolean().default(true),
    askRequesters: z.boolean().default(true),
  }),
  /** The outcome of the last Entra sync (Setup shows it). */
  entraSyncState: z.object({
    at: z.string().nullable().default(null),
    ok: z.boolean().default(false),
    error: z.string().nullable().default(null),
    /** Object IDs the last run missed; missed again next run, their accounts are turned off. */
    missing: z.array(z.string()).default([]),
    result: z
      .object({
        created: z.number(),
        linked: z.number(),
        updated: z.number(),
        turnedOff: z.number(),
        kept: z.number(),
        conflicts: z.number(),
        skipped: z.number(),
        fetched: z.number(),
        note: z.string().nullable(),
        conflictEmails: z.array(z.string()).default([]),
        missingNow: z.number().default(0),
        /** Phase 480: people given another manager, and departments made. */
        managers: z.number().default(0),
        departmentsMade: z.number().default(0),
        /** Phase 480: what was filled in, what was left out and why (src/lib/auth/entra-plan.ts). */
        details: SyncDetailsSchema.nullable().default(null),
      })
      .nullable()
      .default(null),
  }),
  /**
   * The mail servers set in Setup > Mail server settings; null keeps the server configuration's
   * (SMTP_* and IMAP_*). Passwords are sealed with SETTINGS_SECRET_KEY and never leave the server.
   */
  mailServers: z.object({
    outgoing: z.preprocess(withKind("smtp"), z.discriminatedUnion("kind", [SmtpServer, GraphServer]).nullable()).default(null),
    incoming: z.preprocess(withKind("imap"), z.discriminatedUnion("kind", [ImapServer, GraphServer.extend({ folder: z.string().min(1).max(100).default("Inbox") })]).nullable()).default(null),
  }),
  /**
   * The answers a rating question offers, worst first (the reference's satisfaction levels).
   * Kept apart from the survey settings form so saving that form leaves them alone.
   */
  surveyLevels: z.object({
    levels: z.array(z.string().trim().min(1).max(60)).min(2).max(10).default(["Very poor", "Poor", "OK", "Good", "Excellent"]),
  }),
  itsm: z.object({
    problemPrefix: z.string().max(10).default("PB-"),
    changePrefix: z.string().max(10).default("CH-"),
    releasePrefix: z.string().max(10).default("RL-"),
    /** A problem needs a root cause and a resolution before it can be resolved or closed. */
    problemRequireRootCause: z.boolean().default(true),
    /** Closing rules: a closure code is needed to close a problem / complete a change or release. */
    problemRequireClosureCode: z.boolean().default(false),
    changeRequireClosureCode: z.boolean().default(false),
    releaseRequireClosureCode: z.boolean().default(false),
    /** CAB decision: every member must approve, or the first decision wins. */
    cabRule: z.enum(["ALL", "ANY"]).default("ALL"),
    /** What happens when a change is scheduled inside a freeze window (emergency changes are exempt). */
    freezeBehaviour: z.enum(["WARN", "BLOCK"]).default("WARN"),
    /** A closed change can no longer be edited (its tasks, notes and time stay read-only too). */
    lockClosedChanges: z.boolean().default(false),
  }),
  assets: z.object({
    tagPrefix: z.string().max(10).default("AST-"),
    /** Ask people to confirm they received an asset assigned to them. */
    askAcknowledgement: z.boolean().default(true),
    /** Default loan length in days. */
    loanDays: z.number().int().min(1).max(365).default(14),
    /** Lend only assets marked as loanable (Actions > Mark as loanable). */
    loanOnlyLoanable: z.boolean().default(false),
    // Warranty and licence reminders are notification rules since Phase 51.
  }),
  operations: z.object({
    contractPrefix: z.string().max(10).default("CT-"),
    purchasePrefix: z.string().max(10).default("PO-"),
    projectPrefix: z.string().max(10).default("PRJ-"),
    /** ISO code of the currency amounts are shown in. */
    currency: z.enum(["INR", "USD", "EUR", "GBP", "AED", "SAR", "SGD", "AUD", "CAD", "JPY", "ZAR"]).default("INR"),
    /** Purchase order defaults (Setup > Purchase > Purchase default values), filled into new orders. */
    poSalesTaxPercent: z.number().min(0).max(100).default(0),
    poCostCenterId: z.string().max(100).nullable().default(null),
    poShippingAddress: z.string().max(1000).nullable().default(null),
    poBillingAddress: z.string().max(1000).nullable().default(null),
    poTerms: z.string().max(5000).nullable().default(null),
    poSigningAuthority: z.string().max(200).nullable().default(null),
    poRemarks: z.string().max(5000).nullable().default(null),
    /** Sales tax is worked on the shipping cost too (fixed on each order when it is created). */
    poTaxShipping: z.boolean().default(false),
    /** People asked first on every order, as their own approval step (the reference's Approver(s)). */
    poDefaultApproverIds: idList,
    /** The order's owner joins that first step (never the requester). */
    poOwnerApprover: z.boolean().default(false),
    /** Approvers may approve orders only up to their own approval limit (Users > a technician). */
    poApproverLimit: z.boolean().default(false),
    /** Request template for the request raised before a contract ends (null = a plain service request). */
    contractRequestTemplateId: z.string().max(100).nullable().default(null),
  }),
  appearance: z.object({
    /** The organisation's look; people use it unless they choose their own. */
    theme: z.enum(["system", "light", "dark"]).default("light"),
    accent: z.enum(["indigo", "blue", "teal", "violet", "rose"]).default("indigo"),
    fontSize: z.enum(["small", "normal", "large", "auto"]).default("normal"),
    /** The module menu (sidebar, icons-only sidebar, or a bar along the top) and its background. */
    navStyle: z.enum(["sidebar", "lite", "topbar"]).default("sidebar"),
    navBackground: z.enum(["charcoal", "white"]).default("white"),
    /** When false, everyone sees the organisation's look and navigation. */
    allowPersonal: z.boolean().default(true),
  }),
  /** Phase 441: the colours of the mails to customers; null: the organisation's colour (appearance). */
  mailLook: z.object({
    main: z.string().regex(/^#[0-9a-f]{6}$/i).nullable().default(null),
    mark: z.string().regex(/^#[0-9a-f]{6}$/i).nullable().default(null),
  }),
  /**
   * Phase 442: requests raised before this day (YYYY-MM-DD, in the organisation's zone) send customers no
   * automatic mail. Apart from `notifications`, which the junk filter's form writes whole. Null: no limit.
   */
  customerMail: z.object({
    raisedFrom: z.iso.date().nullable().default(null),
  }),
  /** What `npm run db:seed:sample` created, so Setup can remove it again. */
  sampleData: z.object({
    loadedAt: z.string().nullable().default(null),
    ids: z.record(z.string(), z.array(z.string())).default({}),
  }),
  navigation: z.object({
    order: z.array(z.string().max(40)).max(30).default([]),
    more: z.array(z.string().max(40)).max(30).default([]),
  }),
  /**
   * Closure rules beyond the basic request ones in `closure` (Setup > Closure rules). Each
   * module's rules are a nested object; `prefault` fills missing parts so older rows stay valid.
   */
  closureRules: z.object({
    request: z
      .object({
        /** Fields to fill before resolving or closing: standard keys or `cf.<key>` for additional fields. */
        requiredFields: z.array(z.string().max(60)).max(80).default([]),
        checklistsDone: z.boolean().default(false),
        /** A parent request completes only once every child request is completed. */
        childrenClosed: z.boolean().default(false),
        /** Ask the technician to confirm the requester accepted the fix before resolving. */
        confirmAcknowledgement: z.boolean().default(false),
        requireClosureComments: z.boolean().default(false),
        /** Phase 450: which requests close only once their RCA report is uploaded. */
        rca: z.enum(["NONE", "INCIDENT", "ALL"]).default("NONE"),
        /** Move the request on its own when every task (and / or checklist) is finished. */
        autoComplete: z.enum(["NONE", "RESOLVED", "CLOSED"]).default("NONE"),
        autoCompleteWhen: z.enum(["TASKS", "CHECKLISTS", "BOTH"]).default("TASKS"),
      })
      .prefault({}),
    problem: z
      .object({
        requiredFields: z.array(z.string().max(60)).max(80).default([]),
        tasksClosed: z.boolean().default(false),
        needChange: z.boolean().default(false),
        changesClosed: z.boolean().default(false),
        needRequest: z.boolean().default(false),
        approvalsApproved: z.boolean().default(false),
        requireClosureComments: z.boolean().default(false),
      })
      .prefault({}),
    /** Per stage key: fields to fill, and whether the stage's tasks and approvals must be done, before leaving it. */
    change: z.record(z.string(), z.object({ fields: z.array(z.string().max(60)).max(40).default([]), tasksDone: z.boolean().default(false), approvalsApproved: z.boolean().default(false) })).default({}),
    release: z.record(z.string(), z.object({ fields: z.array(z.string().max(60)).max(40).default([]), tasksDone: z.boolean().default(false), approvalsApproved: z.boolean().default(false) })).default({}),
    purchase: z.object({ requiredFields: z.array(z.enum(["requiredBy", "costCenter", "glCode"])).default([]) }).prefault({}),
    task: z.object({ requiredFields: z.array(z.string().max(40)).max(20).default([]) }).prefault({}),
  }),
  notifications: z.object({
    /** Requests matching these conditions send no email notifications at all. */
    junkCriteria: CriteriaSchema.default({ match: "all", conditions: [] }),
  }),
  autoAssign: z.object({
    enabled: z.boolean().default(false),
    appliesTo: z.enum(["INCIDENT", "BOTH"]).default("BOTH"),
    model: z.enum(["ROUND_ROBIN", "LOAD_BALANCING"]).default("ROUND_ROBIN"),
    onCreate: z.boolean().default(true),
    onUpdate: z.boolean().default(false),
    /** Skip technicians who are on leave right now. */
    considerAvailability: z.boolean().default(true),
    excludeTechnicianIds: z.array(z.string()).default([]),
    excludeCriteria: CriteriaSchema.default({ match: "all", conditions: [] }),
  }),
  /** Phase 366: Setup > Backups. The server's backup timer (scripts/backup.sh --queue) makes what the worker queues. */
  backups: z.object({
    enabled: z.boolean().default(false),
    frequency: z.enum(["daily", "weekly"]).default("daily"),
    /** 0 = Sunday ... 6 = Saturday; used when weekly. */
    weekdays: z.array(z.number().int().min(0).max(6)).default([]),
    /** "HH:MM" in the desk's time zone. */
    time: z.string().default("02:15"),
    keepDays: z.number().int().min(1).max(3650).default(14),
    /** "" = the installation's own backups folder; otherwise a full path inside BACKUP_FOLDERS. */
    folder: z.string().default(""),
    /** Scheduled times before this one never count (switched on or changed then). */
    since: z.string().optional(),
    /** Phase 382: copy each backup to Azure storage right after it is made (scripts/backup-offsite.sh). */
    offsite: z.boolean().default(false),
    /** A storage account listed in BACKUP_OFFSITE_ACCOUNTS on the server. */
    offsiteAccount: z.string().default(""),
    offsiteContainer: z.string().default("servicedesk-backups"),
  }),
  /** Phase 366: written by the server's backup timer each time it checks in. */
  backupTimer: z.object({
    lastSeenAt: z.string().nullable().default(null),
  }),
  /** Phase 381: Setup > Data retention. How long the worker's clean-ups keep things (days, 1 to 3650). */
  retention: z.object({
    /** Trashed contracts, projects, milestones and purchase orders, before they go for good. */
    trashDays: z.number().int().min(1).max(3650).default(30),
    /** Bell notifications once read. */
    notificationReadDays: z.number().int().min(1).max(3650).default(90),
    /** Bell notifications whether read or not; never shorter than the read ones'. */
    notificationUnreadDays: z.number().int().min(1).max(3650).default(365),
    /** Setup > System log entries. Phase 414: at least 180 in force (lib/retention.ts), whatever is stored. */
    systemLogDays: z.number().int().min(1).max(3650).default(180),
  }),
  /** Phase 396: Setup > System status. Where problems are announced besides the bell and mail. */
  alertChannel: z.object({
    enabled: z.boolean().default(false),
    format: z.enum(["teams", "json"]).default("teams"),
    /** The address to post to, sealed with SETTINGS_SECRET_KEY: whoever knows it can post there. */
    url: z.string().max(4000).default(""),
  }),
  /** Phase 396: dates an administrator wants warned about, such as a Microsoft secret's end. */
  watchDates: z.object({
    items: z.array(z.object({ name: z.string().min(1).max(100), date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/) })).max(20).default([]),
  }),
  /** Phase 432: Setup > Malware scan. A ClamAV scanner that sees every file from outside before it is stored. */
  malwareScan: z.object({
    enabled: z.boolean().default(false),
    /** Where the scanner (clamd) listens; "clamav" is its name beside the desk's containers. */
    host: z.string().max(253).default("clamav"),
    port: z.number().int().min(1).max(65535).default(3310),
    /** While the scanner does not answer: refuse files, or store them without a scan. */
    whenDown: z.enum(["refuse", "accept"]).default("refuse"),
  }),
  /** Phase 387: Setup > Dashboards > Alert levels. A level per Helpdesk number, absent for none. */
  dashboardAlerts: alertLevelsSchema,
  /** Phase 512: someone said the vault key is kept away from the server too; by its short name, so a new key asks again. */
  vaultKeySaved: z.object({ keyId: z.string().max(40).default(""), at: z.string().max(40).default(""), byName: z.string().max(200).default("") }),
  /** Phase 513: the people the Automation manager calls Management. */
  managementList: z.object({ userIds: z.array(z.string().max(40)).max(50).default([]) }),
} as const;

export type SettingKey = keyof typeof SETTINGS;
export type SettingValue<K extends SettingKey> = z.infer<(typeof SETTINGS)[K]>;

type Tx = Prisma.TransactionClient | typeof db;

/**
 * A stored value as today's schema reads it. Phase 439: the reopen window was kept in days; a row
 * saved then keeps its own length, in hours, until someone saves the page.
 */
export function upgraded(key: SettingKey, value: unknown): unknown {
  if (key !== "requests" || !value || typeof value !== "object" || Array.isArray(value)) return value;
  const { reopenWithinDays: days, ...rest } = value as Record<string, unknown>;
  if (typeof days !== "number" || !Number.isFinite(days) || rest.reopenWithinHours !== undefined) return rest;
  return { ...rest, reopenWithinHours: Math.min(2160, Math.max(0, Math.round(days * 24))) };
}

export async function getSetting<K extends SettingKey>(key: K, tx: Tx = db): Promise<SettingValue<K>> {
  const row = await tx.setting.findUnique({ where: { key } });
  const parsed = SETTINGS[key].safeParse(upgraded(key, row?.value ?? {}));
  // A corrupt row falls back to defaults rather than breaking every request.
  return (parsed.success ? parsed.data : SETTINGS[key].parse({})) as SettingValue<K>;
}

export async function saveSetting<K extends SettingKey>(key: K, value: SettingValue<K>, tx: Tx = db) {
  const data = SETTINGS[key].parse(value) as Prisma.InputJsonValue;
  await tx.setting.upsert({ where: { key }, update: { value: data }, create: { key, value: data } });
}
