import bcrypt from "bcryptjs";
import * as z from "zod";
import { getSetting } from "@/lib/settings";

export const PasswordSchema = z
  .string()
  .min(12, { error: "Use at least 12 characters." })
  .max(128, { error: "Use at most 128 characters." })
  .regex(/[a-zA-Z]/, { error: "Include at least one letter." })
  .regex(/[0-9]/, { error: "Include at least one number." });

/** Phase 503: the length asked for is a setting, never under the 12 above. The answer to show, or null. */
export async function passwordTooShort(password: string): Promise<string | null> {
  const { minPassword } = await getSetting("signInRules");
  return password.length < minPassword ? `Use at least ${minPassword} characters.` : null;
}

export const hashPassword = (password: string) => bcrypt.hash(password, 12);
export const verifyPassword = (password: string, hash: string) => bcrypt.compare(password, hash);
