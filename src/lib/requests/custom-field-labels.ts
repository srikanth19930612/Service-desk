import type { CustomFieldType } from "./custom-fields";

export const CUSTOM_FIELD_TYPE_LABEL: Record<CustomFieldType, string> = {
  TEXT: "Single line text",
  TEXTAREA: "Multi-line text",
  NUMBER: "Number",
  DATE: "Date",
  SELECT: "Pick list",
  MULTI_SELECT: "Multi-select list",
  CHECKBOX: "Check box",
};
