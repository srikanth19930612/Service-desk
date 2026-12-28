import { redirect } from "next/navigation";
import { requireVault } from "@/lib/vault/session";

/** Phase 512: what was done with passwords is in the desk's audit log. Notes sent before that still point here. */
export default async function VaultLogPage() {
  await requireVault("edit");
  redirect("/admin/audit-log?entity=Credential");
}
