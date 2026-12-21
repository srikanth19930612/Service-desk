// Default helpdesk configuration. Idempotent: existing rows (matched by name / key) are kept.
import type { PrismaClient } from "../src/generated/prisma/client";
import { NOTIFICATION_EVENTS } from "../src/lib/requests/notification-events";

type Named = { name: string; description?: string; color?: string };

type NamedDelegate = { upsert: (args: { where: { name: string }; update: object; create: object }) => Promise<unknown> };

async function upsertNamed(delegate: unknown, rows: Named[]) {
  const d = delegate as NamedDelegate;
  for (const [i, r] of rows.entries()) {
    await d.upsert({ where: { name: r.name }, update: {}, create: { ...r, sortOrder: i } });
  }
}

export async function seedHelpdesk(db: PrismaClient) {
  const statuses = [
    { systemKey: "open", name: "Open", description: "Waiting to be worked on", color: "#2563eb", statusType: "IN_PROGRESS", stopTimer: false },
    { systemKey: "in_progress", name: "In Progress", description: "Someone is working on it", color: "#7c3aed", statusType: "IN_PROGRESS", stopTimer: false },
    { systemKey: "on_hold", name: "On Hold", description: "Paused, waiting on someone else; SLA clock stops", color: "#d97706", statusType: "IN_PROGRESS", stopTimer: true },
    { systemKey: "resolved", name: "Resolved", description: "Fix delivered, waiting for the requester to confirm", color: "#16a34a", statusType: "COMPLETED", stopTimer: true },
    { systemKey: "closed", name: "Closed", description: "Finished", color: "#475569", statusType: "COMPLETED", stopTimer: true },
    { systemKey: "canceled", name: "Canceled", description: "Withdrawn or not needed", color: "#94a3b8", statusType: "COMPLETED", stopTimer: true },
  ] as const;
  for (const [i, s] of statuses.entries()) {
    await db.status.upsert({ where: { systemKey: s.systemKey }, update: {}, create: { ...s, sortOrder: i } });
  }

  await upsertNamed(db.priority, [
    { name: "Critical", description: "Business stopped; act immediately", color: "#b91c1c" },
    { name: "High", description: "Major disruption for many people", color: "#ea580c" },
    { name: "Medium", description: "Service degraded, workaround exists", color: "#ca8a04" },
    { name: "Low", description: "Minor issue or single user", color: "#16a34a" },
  ]);
  await upsertNamed(db.impact, [
    { name: "Organization", description: "Affects the whole organization" },
    { name: "Department", description: "Affects a department or site" },
    { name: "Team", description: "Affects a group of people" },
    { name: "Individual", description: "Affects one person" },
  ]);
  await upsertNamed(db.urgency, [
    { name: "Urgent", description: "Work cannot continue" },
    { name: "High", description: "Work is badly slowed" },
    { name: "Medium", description: "Work continues with difficulty" },
    { name: "Low", description: "Can wait" },
  ]);

  // Matrix: impact rank + urgency rank -> priority.
  const [impacts, urgencies, priorities] = await Promise.all([
    db.impact.findMany({ orderBy: { sortOrder: "asc" } }),
    db.urgency.findMany({ orderBy: { sortOrder: "asc" } }),
    db.priority.findMany({ orderBy: { sortOrder: "asc" } }),
  ]);
  if ((await db.priorityMatrix.count()) === 0 && priorities.length >= 4) {
    for (const [i, impact] of impacts.entries()) {
      for (const [j, urgency] of urgencies.entries()) {
        const score = i + j; // 0 (worst) .. 6
        const p = score <= 0 ? priorities[0] : score <= 2 ? priorities[1] : score <= 4 ? priorities[2] : priorities[3];
        await db.priorityMatrix.create({ data: { impactId: impact.id, urgencyId: urgency.id, priorityId: p.id } });
      }
    }
  }

  await upsertNamed(db.level, [
    { name: "Tier 1", description: "Service desk: triage and quick fixes" },
    { name: "Tier 2", description: "Specialist support" },
    { name: "Tier 3", description: "Engineering or vendor support" },
  ]);
  const modes = [
    { systemKey: "email", name: "Email", description: "Raised by email" },
    { systemKey: "portal", name: "Self-service portal", description: "Raised by the requester online" },
    { systemKey: "web", name: "Technician console", description: "Logged by a technician" },
    { systemKey: "phone", name: "Phone", description: "Reported by phone" },
    { systemKey: "walk_in", name: "Walk-in", description: "Reported in person" },
    { systemKey: "chat", name: "Chat", description: "Reported over chat" },
  ];
  for (const [i, m] of modes.entries()) {
    await db.mode.upsert({ where: { systemKey: m.systemKey }, update: {}, create: { ...m, sortOrder: i } });
  }
  await upsertNamed(db.requestType, [
    { name: "Incident", description: "Something is broken or degraded" },
    { name: "Service Request", description: "Asking for something new" },
    { name: "Information", description: "A question" },
  ]);
  await upsertNamed(db.closureCode, [
    { name: "Fixed", description: "The problem was fixed" },
    { name: "Workaround provided", description: "A workaround was given; root cause remains" },
    { name: "Duplicate", description: "Already reported in another request" },
    { name: "No response", description: "Requester did not respond" },
    { name: "Not reproducible", description: "Could not reproduce the problem" },
  ]);
  await upsertNamed(db.problemClosureCode, [
    { name: "Root cause fixed", description: "The underlying fault was removed" },
    { name: "Accepted risk", description: "The cause stays; the business accepts the impact" },
    { name: "Duplicate problem", description: "Already tracked in another problem" },
    { name: "Could not find cause", description: "Investigation ended without a root cause" },
  ]);
  await upsertNamed(db.taskType, [
    { name: "Implementation", description: "Hands-on work" },
    { name: "Review", description: "Check or approve work" },
    { name: "Procurement", description: "Order hardware or software" },
  ]);
  await upsertNamed(db.worklogType, [
    { name: "Troubleshooting" },
    { name: "Remote session" },
    { name: "On-site visit" },
    { name: "Travel" },
  ]);
  await upsertNamed(db.unavailabilityType, [
    { name: "Holiday", description: "Planned time off" },
    { name: "Sick leave", description: "Unwell and away" },
    { name: "Training", description: "On a course or at an event" },
    { name: "Personal", description: "Personal or family matters" },
    { name: "Business trip", description: "Travelling for work" },
  ]);
  await upsertNamed(db.announcementType, [
    { name: "Outage", description: "A service is down", color: "#dc2626" },
    { name: "Planned maintenance", description: "Work that will interrupt a service", color: "#d97706" },
    { name: "News", description: "General information", color: "#2563eb" },
  ]);
  for (const [name, level] of [
    ["CEO", "ORGANIZATION"],
    ["CIO", "ORGANIZATION"],
    ["Regional Manager", "REGION"],
    ["Site Manager", "SITE"],
    ["Department Head", "DEPARTMENT"],
    ["Group Head", "GROUP"],
  ] as const) {
    await db.orgRole.upsert({ where: { name }, update: {}, create: { name, level } });
  }
  await upsertNamed(db.projectType, [
    { name: "Infrastructure", description: "Networks, servers and data centres" },
    { name: "Rollout", description: "Deploying something to many people or sites" },
    { name: "Upgrade", description: "Moving to a newer version" },
  ]);
  await db.solutionTemplate.upsert({
    where: { name: "How-to article" },
    update: {},
    create: { name: "How-to article", title: "How to ", content: "Applies to:\n\nSymptoms:\n\nCause:\n\nSteps:\n1. \n2. \n3. \n" },
  });

  const tree: Record<string, Record<string, string[]>> = {
    Hardware: { Laptop: ["Battery", "Screen", "Keyboard"], Desktop: ["Will not start", "Peripherals"], Printer: ["Paper jam", "Toner", "Driver"] },
    Software: { "Business applications": ["Access", "Error message"], "Office suite": ["Install", "Licence"], "Operating system": ["Update", "Performance"] },
    Network: { "Wi-Fi": ["Cannot connect", "Slow"], VPN: ["Cannot connect", "Access request"], Internet: ["Outage"] },
    Accounts: { "Password reset": [], "New account": [], "Access change": [] },
    Email: { Mailbox: ["Full", "Shared mailbox access"], Spam: [] },
    Telephony: { "Desk phone": [], Mobile: [] },
  };
  for (const [cat, subs] of Object.entries(tree)) {
    const category = await db.category.upsert({ where: { name: cat }, update: {}, create: { name: cat } });
    for (const [sub, items] of Object.entries(subs)) {
      const subCategory = await db.subCategory.upsert({
        where: { categoryId_name: { categoryId: category.id, name: sub } },
        update: {},
        create: { categoryId: category.id, name: sub },
      });
      for (const item of items) {
        await db.item.upsert({
          where: { subCategoryId_name: { subCategoryId: subCategory.id, name: item } },
          update: {},
          create: { subCategoryId: subCategory.id, name: item },
        });
      }
    }
  }

  const medium = priorities.find((p) => p.name === "Medium");
  const templateDefaults = medium ? { priorityId: medium.id } : {};
  await db.requestTemplate.upsert({
    where: { name: "Default incident" },
    update: {},
    create: { name: "Default incident", description: "Standard form for reporting a problem", kind: "INCIDENT", isDefault: true, defaults: templateDefaults },
  });
  await db.requestTemplate.upsert({
    where: { name: "General service request" },
    update: {},
    create: { name: "General service request", description: "Ask for something that is not broken", kind: "SERVICE_REQUEST", isDefault: true, defaults: templateDefaults },
  });

  // Reply and resolution templates technicians can insert.
  await db.responseTemplate.upsert({
    where: { name: "Need more details" },
    update: {},
    create: {
      name: "Need more details",
      kind: "REPLY",
      body: "Hello {{requester.name}},\n\nThanks for raising {{request.ref}}. To look into this we need a little more information: when did it start, and what do you see on screen (a screenshot helps)?\n\nRegards,\n{{me.name}}",
    },
  });
  await db.responseTemplate.upsert({
    where: { name: "Fixed after restart" },
    update: {},
    create: {
      name: "Fixed after restart",
      kind: "RESOLUTION",
      body: "The service was restarted and the problem no longer occurs. If it comes back, reply to {{request.ref}} and we will reopen it.",
    },
  });

  // One SLA per priority, for incidents and service requests.
  const targets: Record<string, [number, number]> = { Critical: [15, 240], High: [30, 480], Medium: [120, 1440], Low: [240, 2880] };
  for (const kind of ["INCIDENT", "SERVICE_REQUEST"] as const) {
    for (const [i, p] of priorities.entries()) {
      const t = targets[p.name];
      if (!t) continue;
      const name = `${p.name} ${kind === "INCIDENT" ? "incident" : "service request"} SLA`;
      await db.sla.upsert({
        where: { name },
        update: {},
        create: {
          name,
          description: `Default target for ${p.name.toLowerCase()} priority`,
          kind,
          sortOrder: i,
          criteria: { match: "all", conditions: [{ field: "priorityId", operator: "is", value: [p.id] }] },
          responseMinutes: t[0],
          resolutionMinutes: kind === "INCIDENT" ? t[1] : t[1] * 2,
          escalations: {
            create: [
              { kind: "RESOLUTION", level: 1, offsetMinutes: -30, notifyTechnician: true },
              { kind: "RESOLUTION", level: 2, offsetMinutes: 0, notifyTechnician: true, notifyGroup: true },
            ],
          },
        },
      });
    }
  }

  for (const n of NOTIFICATION_EVENTS) {
    await db.notificationTemplate.upsert({
      where: { event: n.event },
      update: {},
      // Phase 396: the noisy ones start switched off, as they are where no row was made.
      create: { event: n.event, subject: n.subject, body: n.body, enabled: n.defaultEnabled !== false },
    });
  }

  await seedCatalog(db);
  await seedKnowledgeBase(db);
}

/** Starter topics and a few public articles. Skipped once any solution exists. */
async function seedKnowledgeBase(db: PrismaClient) {
  const topics: Record<string, string> = {};
  for (const [i, name] of ["Accounts and passwords", "Email", "Network and VPN", "Printing", "Software"].entries()) {
    const existing = await db.solutionTopic.findFirst({ where: { name, parentId: null } });
    topics[name] = (existing ?? (await db.solutionTopic.create({ data: { name, sortOrder: i } }))).id;
  }
  if ((await db.solution.count()) > 0) return;

  const articles = [
    {
      topic: "Accounts and passwords",
      title: "Reset your password",
      keywords: ["password", "locked out", "login"],
      content:
        "1. Go to the sign-in page and choose \"Forgot password?\".\n2. Enter your work email address.\n3. Open the email we send you and follow the link within one hour.\n4. Choose a new password of at least 12 characters with letters and numbers.\n\nIf you do not receive the email within ten minutes, check your junk folder, then raise a request.",
    },
    {
      topic: "Network and VPN",
      title: "VPN will not connect",
      keywords: ["vpn", "remote", "connection"],
      content:
        "1. Check that you have a working internet connection by opening any public website.\n2. Quit the VPN client completely and start it again.\n3. Make sure the date and time on your computer are correct; wrong clocks break secure connections.\n4. Restart your computer.\n\nStill failing? Raise a request and include the error message shown by the VPN client.",
    },
    {
      topic: "Printing",
      title: "Clear a paper jam",
      keywords: ["printer", "paper jam", "tray"],
      content:
        "1. Switch the printer off and wait a minute for it to cool.\n2. Open the front cover and pull jammed paper out slowly in the direction it travels.\n3. Remove the paper tray, fan the stack, and put it back no higher than the fill line.\n4. Switch the printer on and print a test page.\n\nDo not use tools inside the printer. If the jam comes back, raise a request with the printer name.",
    },
    {
      topic: "Email",
      title: "Mailbox is full",
      keywords: ["email", "mailbox", "storage", "quota"],
      content:
        "1. Empty the Deleted Items and Junk folders.\n2. Sort your inbox by size and delete or archive large old messages.\n3. Save attachments you need to your documents folder, then delete the emails.\n\nIf you need a larger mailbox for business reasons, raise a request and say why.",
    },
    {
      topic: "Software",
      title: "Request new software",
      keywords: ["software", "install", "licence"],
      content:
        "Use the \"Install software\" service in the portal catalog. Tell us the product name and version, and whether you already have a licence. Some software needs your manager's approval before it can be installed.",
    },
  ];
  for (const a of articles) {
    const [{ nextval }] = await db.$queryRaw<{ nextval: bigint }[]>`SELECT nextval('solution_number_seq')`;
    await db.solution.create({
      data: {
        number: Number(nextval),
        title: a.title,
        content: a.content,
        keywords: a.keywords,
        topicId: topics[a.topic],
        status: "APPROVED",
        isPublic: true,
        approvedAt: new Date(),
      },
    });
  }
}

/** Starter service catalog and survey questions. Existing rows are left alone. */
async function seedCatalog(db: PrismaClient) {
  const categories = [
    { name: "Hardware and equipment", description: "Laptops, monitors, phones and accessories" },
    { name: "Access and accounts", description: "Accounts for new starters and access to systems" },
    { name: "Software", description: "Installing and licensing applications" },
  ];
  const ids: Record<string, string> = {};
  for (const [i, c] of categories.entries()) {
    const row = await db.serviceCategory.upsert({ where: { name: c.name }, update: {}, create: { ...c, sortOrder: i } });
    ids[c.name] = row.id;
  }
  const medium = await db.priority.findUnique({ where: { name: "Medium" } });
  const defaults = medium ? { priorityId: medium.id } : {};

  const templates = [
    {
      name: "New laptop",
      description: "Request a laptop for yourself or a new team member",
      category: "Hardware and equipment",
      questions: [
        { id: "model", label: "Which kind of laptop?", type: "SELECT", required: true, options: ["Standard", "Developer", "Designer"] },
        { id: "needed", label: "Needed by", type: "DATE", required: true },
        { id: "extras", label: "Accessories", type: "MULTI", required: false, options: ["Monitor", "Keyboard", "Mouse", "Headset", "Docking station"] },
      ],
      approvalConfig: [{ approvers: [{ type: "manager" }] }],
      taskTemplates: [
        { title: "Order the laptop", trigger: "approval" },
        { title: "Install standard image and software", trigger: "approval" },
        { title: "Hand over and collect signature", trigger: "approval" },
      ],
    },
    {
      name: "Access to an application",
      description: "Get access to a business system you do not have yet",
      category: "Access and accounts",
      questions: [
        { id: "app", label: "Application", type: "TEXT", required: true },
        { id: "level", label: "Access needed", type: "SELECT", required: true, options: ["Read only", "Edit", "Administrator"] },
        { id: "why", label: "Why do you need it?", type: "PARAGRAPH", required: true },
      ],
      approvalConfig: [{ approvers: [{ type: "manager" }] }],
      taskTemplates: [{ title: "Grant access and confirm with the requester", trigger: "approval" }],
    },
    {
      name: "New starter accounts",
      description: "Accounts, email and equipment for someone joining the company",
      category: "Access and accounts",
      questions: [
        { id: "name", label: "New starter full name", type: "TEXT", required: true },
        { id: "start", label: "Start date", type: "DATE", required: true },
        { id: "title", label: "Job title", type: "TEXT", required: true },
        { id: "laptop", label: "Needs a laptop?", type: "YES_NO", required: true },
      ],
      approvalConfig: [],
      taskTemplates: [
        { title: "Create directory account and mailbox", trigger: "create" },
        { title: "Add to department groups and shared drives", trigger: "create" },
        { title: "Prepare equipment", trigger: "create" },
      ],
    },
    {
      name: "Install software",
      description: "Install an application on your computer",
      category: "Software",
      questions: [
        { id: "software", label: "Software name and version", type: "TEXT", required: true },
        { id: "licence", label: "Do you already have a licence?", type: "YES_NO", required: true },
      ],
      approvalConfig: [],
      taskTemplates: [],
    },
  ];
  for (const t of templates) {
    await db.requestTemplate.upsert({
      where: { name: t.name },
      update: {},
      create: {
        name: t.name,
        description: t.description,
        kind: "SERVICE_REQUEST",
        showToRequester: true,
        serviceCategoryId: ids[t.category],
        defaults: { ...defaults, subject: t.name },
        questions: t.questions,
        approvalConfig: t.approvalConfig,
        taskTemplates: t.taskTemplates,
      },
    });
  }

  if ((await db.surveyQuestion.count()) === 0) {
    await db.surveyQuestion.createMany({
      data: [
        { text: "How satisfied are you with how your request was handled?", type: "RATING", sortOrder: 0 },
        { text: "How satisfied are you with how quickly it was resolved?", type: "RATING", sortOrder: 1 },
        { text: "Was the problem fully solved?", type: "YES_NO", sortOrder: 2 },
      ],
    });
  }
}
