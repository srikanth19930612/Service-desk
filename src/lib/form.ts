import * as z from "zod";
import { Prisma } from "@/generated/prisma/client";
import "@/lib/form-messages";

export type FormState =
  /** `notes`: lines under the message, such as the records a list action could not change and why. */
  | { ok?: boolean; message?: string; error?: string; fieldErrors?: Record<string, string[] | undefined>; notes?: string[] }
  | undefined;

/** Reads a FormData into a plain object; repeated keys (multi-selects) become arrays. */
export function formToObject(formData: FormData) {
  const out: Record<string, FormDataEntryValue | FormDataEntryValue[]> = {};
  for (const [key, value] of formData.entries()) {
    if (key.startsWith("$ACTION")) continue;
    const existing = out[key];
    if (existing === undefined) out[key] = value;
    else out[key] = Array.isArray(existing) ? [...existing, value] : [existing, value];
  }
  return out;
}

export type ParseResult<T> = { ok: true; data: T } | { ok: false; state: FormState };

export function parseForm<S extends z.ZodType>(schema: S, formData: FormData): ParseResult<z.infer<S>> {
  const parsed = schema.safeParse(formToObject(formData));
  if (parsed.success) return { ok: true, data: parsed.data };
  return { ok: false, state: { fieldErrors: z.flattenError(parsed.error).fieldErrors as Record<string, string[]> } };
}

/** Maps known database errors to user-facing form errors; rethrows anything else. */
export function dbErrorToState(err: unknown, uniqueField = "name"): FormState {
  if (err instanceof Prisma.PrismaClientKnownRequestError) {
    if (err.code === "P2002") return { fieldErrors: { [uniqueField]: ["This value is already in use."] } };
    if (err.code === "P2003") return { error: "This record is still referenced elsewhere and cannot be removed." };
    if (err.code === "P2025") return { error: "This record no longer exists." };
  }
  throw err;
}

// Common field coercions for FormData input.
export const zText = (max = 200) => z.string().trim().min(1, { error: "Required." }).max(max);
export const zOptionalText = (max = 2000) =>
  z
    .string()
    .trim()
    .max(max)
    .optional()
    .transform((v) => (v ? v : null));
export const zOptionalId = z
  .string()
  .optional()
  .transform((v) => (v ? v : null));
// Unchecked checkboxes are absent from FormData, so the key must be optional.
export const zCheckbox = z
  .string()
  .optional()
  .transform((v) => v === "on" || v === "true");
export const zIdList = z
  .union([z.string(), z.array(z.string())])
  .optional()
  .transform((v) => (v === undefined ? [] : (Array.isArray(v) ? v : [v]).filter(Boolean)));
