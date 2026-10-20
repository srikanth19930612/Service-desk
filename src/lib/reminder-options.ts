// The choices of a reminder's "Email me before" field. Pure, for forms and lists.

/** The reference's "Email me before" choices, in minutes ("" = never); "At the time" is ours. */
export const EMAIL_BEFORE = [
  { value: "", label: "Never" },
  { value: "0", label: "At the time" },
  { value: "15", label: "15 minutes" },
  { value: "30", label: "30 minutes" },
  { value: "45", label: "45 minutes" },
  { value: "60", label: "1 hour" },
  { value: "120", label: "2 hours" },
  { value: "360", label: "6 hours" },
  { value: "720", label: "12 hours" },
  { value: "1440", label: "1 day" },
  { value: "2880", label: "2 days" },
  { value: "10080", label: "1 week" },
] as const;

export const emailBeforeLabel = (minutes: number | null) => EMAIL_BEFORE.find((o) => o.value === (minutes === null ? "" : String(minutes)))?.label ?? `${minutes} minutes`;
