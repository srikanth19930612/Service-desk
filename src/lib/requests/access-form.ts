// Phase 452: a ready-made form for access to an application: what, which level and for how long, each
// choice explained. Offered in the template's questions, and the default template's. The list of
// applications is a start: every company puts its own there.
import type { Question } from "./catalog";

export const NOT_LISTED = "Not in the list";

export const ACCESS_QUESTIONS: Question[] = [
  {
    id: "app",
    label: "Application or system",
    type: "SELECT",
    required: true,
    help: `Pick what you need to open. If it is not there, choose "${NOT_LISTED}" and write its name.`,
    options: ["Email and Office apps", "Shared folder", "VPN or remote access", "Business application", NOT_LISTED],
    optionHelp: {
      "Email and Office apps": "Mailbox, calendar, Word, Excel, Teams and the like.",
      "Shared folder": "A folder on the file server or in the cloud that a team works in.",
      "VPN or remote access": "To reach the office network from home or from a site.",
      "Business application": "Accounts, stock, HR or another program your work needs.",
    },
  },
  { id: "appName", label: "Name of the application or folder", type: "TEXT", required: true, help: "As it is written on its sign-in page, or the folder's full path.", showWhen: { id: "app", values: ["Shared folder", "Business application", NOT_LISTED] } },
  {
    id: "need",
    label: "What do you need?",
    type: "SELECT",
    required: true,
    options: ["New access", "Change my access", "Remove access"],
    optionHelp: { "New access": "You cannot open it today.", "Change my access": "You can open it, but not do everything you need.", "Remove access": "You no longer need it." },
  },
  {
    id: "level",
    label: "Level of access",
    type: "SELECT",
    required: true,
    help: "Ask for the lowest level that lets you do your work.",
    options: ["Read only", "Edit", "Administrator"],
    optionHelp: { "Read only": "Open and read. You cannot change anything.", Edit: "Read, add and change records or files.", Administrator: "Change settings and other people's access. It needs a good reason." },
    showWhen: { id: "need", values: ["New access", "Change my access"] },
  },
  {
    id: "duration",
    label: "How long do you need it?",
    type: "SELECT",
    required: true,
    options: ["As long as I do this job", "Until a date"],
    optionHelp: { "Until a date": "It is taken away after that date." },
    showWhen: { id: "need", values: ["New access", "Change my access"] },
  },
  { id: "until", label: "Access until", type: "DATE", required: true, showWhen: { id: "duration", values: ["Until a date"] } },
  { id: "needed", label: "Needed by", type: "DATE", required: false, help: "Leave it empty when there is no hurry." },
  { id: "why", label: "Why do you need it?", type: "PARAGRAPH", required: true, help: "What work can you not do without it? Your approver reads this." },
];
