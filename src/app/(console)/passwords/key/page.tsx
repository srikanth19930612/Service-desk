import { redirect } from "next/navigation";
import { ActionForm } from "@/components/action-form";
import { Card, PageHeader, Table, Td } from "@/components/ui";
import { formatTime } from "@/lib/time";
import { resealNeeded, sealFailed, vaultKeyState } from "@/lib/vault/key-state";
import { unlockedUntil } from "@/lib/vault/service";
import { requireVault } from "@/lib/vault/session";
import { resealAction } from "../actions";
import { UnlockBar } from "../vault-ui";
import { VaultOff } from "../vault-off";

const values = (n: number) => `${n} ${n === 1 ? "value" : "values"}`;

/**
 * Phase 431: the vault's key, and the step of a change of key that is done here. Which key sealed how many kept
 * values, whether a previous key is still held, and "Seal everything with the key in use". The keys themselves
 * live only in the server's configuration; this page shows their short names, which open nothing.
 */
export default async function VaultKeyPage() {
  const { actor, siteIds } = await requireVault("edit");
  // The count and the sealing reach every login, so the page is for those whose right does too.
  if (siteIds !== null) redirect("/forbidden");
  const header = (
    <PageHeader
      back={{ href: "/passwords", label: "Passwords" }}
      title="Vault key"
      description="The key that seals the kept passwords lives only in the server's configuration. This page shows which key sealed what, and does the middle step when the key is changed."
    />
  );
  const state = await vaultKeyState();
  if (!state) {
    return (
      <div>
        {header}
        <VaultOff />
      </div>
    );
  }
  const until = await unlockedUntil(actor);
  const todo = resealNeeded(state);
  const failed = sealFailed(state);
  const stage = state.unreadable ? "unreadable" : state.previousId ? (todo ? "sealing" : "remove-previous") : todo ? "older" : "settled";

  return (
    <div className="space-y-4">
      {header}
      <UnlockBar until={until?.toISOString() ?? null} time={formatTime(until)} />

      {state.unreadable ? (
        <Card className="max-w-3xl space-y-2 border border-red-300 bg-red-50 p-4 text-sm text-red-900" data-vault-key-alert>
          <h2 className="text-base font-semibold">{values(state.unreadable)} cannot be opened on this server</h2>
          <p>
            {state.unreadable === 1 ? "It was" : "They were"} sealed with a key this server does not hold{state.missingKeys.filter((k) => k !== "?").length ? ` (key ${state.missingKeys.filter((k) => k !== "?").join(", ")})` : ""}. Nothing is lost
            while that key exists: put it in the server&apos;s configuration as <code>VAULT_KEY_PREVIOUS</code>, restart, and seal everything again here. Do not change these passwords in the desk before
            then: a change replaces what cannot be read.
          </p>
        </Card>
      ) : null}

      {failed ? (
        <Card className="max-w-3xl space-y-2 border border-red-300 bg-red-50 p-4 text-sm text-red-900" data-vault-key-alert>
          <h2 className="text-base font-semibold">Sealing again could not open {values(failed)}</h2>
          <p>
            The {state.previousId ? "keys this server holds" : "key in use"} did not seal {failed === 1 ? "it" : "them"}. Nothing was changed. Put the key that did seal {failed === 1 ? "it" : "them"} in the
            server&apos;s configuration as <code>VAULT_KEY_PREVIOUS</code>, restart, and seal again. Do not change these passwords in the desk before then: a change replaces what cannot be read.
          </p>
        </Card>
      ) : null}

      <Card className="max-w-3xl space-y-3 p-4 text-sm text-slate-700" data-vault-key={stage}>
        <h2 className="text-base font-semibold text-sd-title">Where the keys stand</h2>
        <Table head={["Sealed with", "Values"]} flush>
          <tr data-key-row="current">
            <Td>
              The key in use <span className="font-mono text-xs text-slate-500">({state.keyId})</span>
            </Td>
            <Td>{state.current}</Td>
          </tr>
          {state.previousId ? (
            <tr data-key-row="previous">
              <Td>
                The previous key <span className="font-mono text-xs text-slate-500">({state.previousId})</span>
              </Td>
              <Td>{state.previous}</Td>
            </tr>
          ) : null}
          {state.older ? (
            <tr data-key-row="older">
              <Td>A key the value does not name (kept before keys were named)</Td>
              <Td>{state.older}</Td>
            </tr>
          ) : null}
          {state.unreadable ? (
            <tr data-key-row="unreadable">
              <Td>A key this server does not hold</Td>
              <Td>{state.unreadable}</Td>
            </tr>
          ) : null}
        </Table>
        <p className="text-xs text-slate-500">A value is one password of one login (the current one or an earlier one that is kept) or one login&apos;s notes. {values(state.total)} in all.</p>

        {stage === "sealing" ? (
          <p>
            A change of key is under way: the server holds the new key and the previous one, and {values(state.previous + state.older)} still {state.previous + state.older === 1 ? "needs" : "need"} the previous key.
            Seal everything with the key in use, below.
          </p>
        ) : stage === "remove-previous" ? (
          <p data-vault-key-next>
            Nothing needs the previous key any more. The person who looks after the server finishes the change there (<code>scripts/vault-key.sh finish</code>). Keep the old key with the backups made
            before today, for as long as those backups are kept: a restore from one of them needs it.
          </p>
        ) : stage === "older" ? (
          <p>
            {values(state.older)} {state.older === 1 ? "was" : "were"} kept before values named their key, so nothing here shows which key sealed {state.older === 1 ? "it" : "them"}. Seal everything
            again once: what the key in use opens gets its name written in, and what it cannot open is counted and left as it is.
          </p>
        ) : stage === "settled" ? (
          <p>Everything is sealed with the key in use. Nothing to do.</p>
        ) : null}

        {todo ? (
          <ActionForm action={resealAction} submitLabel="Seal everything with the key in use" className="space-y-2">
            <p className="text-xs text-slate-500">
              Opens each value with the key that sealed it and seals it with the key in use. No password changes and none is shown. It can be stopped and run again. The vault must be unlocked.
            </p>
          </ActionForm>
        ) : null}
      </Card>

      <Card className="max-w-3xl space-y-2 p-4 text-sm text-slate-700">
        <h2 className="text-base font-semibold text-sd-title">Changing the key</h2>
        <p>Change it when someone who had the key leaves, when it may have been seen, or once a year. The person who looks after the server does steps 1, 2 and 4.</p>
        <ol className="list-decimal space-y-1 pl-5">
          <li>On the server: take a backup, and keep the present key with it.</li>
          <li>
            On the server: <code>scripts/vault-key.sh change</code>. It makes a new key, keeps the present one beside it as the previous key, and restarts the desk. Everything keeps opening.
          </li>
          <li>Here: unlock the vault and press &quot;Seal everything with the key in use&quot;.</li>
          <li>
            On the server: <code>scripts/vault-key.sh finish</code>. It removes the previous key, and refuses while anything still needs it.
          </li>
        </ol>
        <p>The deployment guide, section &quot;Passwords&quot;, says more.</p>
      </Card>
    </div>
  );
}
