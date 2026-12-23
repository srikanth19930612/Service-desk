import { Card } from "@/components/ui";

/** Shown instead of the vault while the server has no vault key. */
export function VaultOff() {
  return (
    <Card className="max-w-3xl space-y-2 p-5 text-[0.875rem] text-sd-text" data-vault="off">
      <h2 className="text-base font-semibold text-sd-title">The password vault is not switched on</h2>
      <p>
        Passwords are sealed with a key of their own, which lives only in the server&apos;s configuration (<code>VAULT_KEY</code>). No key is set yet, so nothing can be kept here.
      </p>
      <p>
        The person who looks after the server sets it once: the deployment guide, section &quot;Passwords&quot;, has the two commands. Keep a copy of the key away from the server: without it the kept passwords
        cannot be read by anyone, ever.
      </p>
    </Card>
  );
}