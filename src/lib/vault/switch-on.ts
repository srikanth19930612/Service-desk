// Phase 510: the commands that switch the password manager on, in one place. Setup > Password
// manager shows them and docs/DEPLOYMENT.md, section 11, holds the same lines (a test compares the
// two). They are written for someone who copies them one block at a time: a key that is already
// there is never replaced, the key is never part of a command that is typed (so it is in no shell
// history), and the last block says whether it worked. Nothing here makes, reads or shows a key.

export type SwitchOnStep = { title: string; before: string; commands: string; after: string };

const COMPOSE = "docker compose --env-file .env.deploy -f docker-compose.prod.yml";

const RESTART = [`${COMPOSE} up -d web worker`, `scripts/vault-key.sh status`].join("\n");
const RESTARTED = "It answers with a line that begins key= and eight letters or digits: the key's short name, not the key itself.";

/**
 * For a desk that keeps logins but has lost its key line, as after going back to an earlier version.
 * A new key would open none of them: the saved copy goes back in.
 */
export const KEY_BACK_STEPS: SwitchOnStep[] = [
  {
    title: "Put the saved copy back",
    before: "On the server, in the desk's folder. Paste these lines, press Enter, then paste your saved copy of the key and press Enter again. Nothing is shown while you paste it.",
    commands: [
      `if grep -q '^VAULT_KEY="\\?[^"[:space:]]' .env.deploy; then`,
      `  echo "STOP: the settings file has a key already. Nothing was changed."`,
      `else`,
      `  read -rsp "Paste your saved copy of the key: " k; echo`,
      `  if [[ "$k" =~ ^[A-Za-z0-9+/]{43}=$ ]]; then`,
      `    sed -i '/^VAULT_KEY=/d' .env.deploy`,
      `    printf '\\nVAULT_KEY="%s"\\n' "$k" >> .env.deploy`,
      `    echo "DONE"`,
      `  else`,
      `    echo "That is not a whole key of 44 characters. Nothing was changed."`,
      `  fi`,
      `  unset k`,
      `fi`,
    ].join("\n"),
    after: "It must answer DONE. If it says STOP, only the restart below is missing.",
  },
  { title: "Restart the desk", before: "The desk is away for a short moment while it starts again.", commands: RESTART, after: `${RESTARTED} The first line must end with unreadable=0. With any other number it is not the key the passwords were sealed with: change no password in the desk, and put the right copy into that line of the settings file.` },
];

export const SWITCH_ON_STEPS: SwitchOnStep[] = [
  {
    title: "Make the key",
    before: "On the server, in the desk's folder. This writes a new key into the desk's settings file, and refuses when there is one already.",
    commands: [
      `if grep -q '^VAULT_KEY="\\?[^"[:space:]]' .env.deploy; then`,
      `  echo "STOP: this desk already has a vault key. Nothing was changed."`,
      `else`,
      `  sed -i '/^VAULT_KEY=/d' .env.deploy`,
      `  printf '\\nVAULT_KEY="%s"\\n' "$(openssl rand -base64 32)" >> .env.deploy`,
      `  grep -Ecx 'VAULT_KEY="[A-Za-z0-9+/]{43}="' .env.deploy`,
      `fi`,
    ].join("\n"),
    after: "It must answer 1. With any other answer stop here: the desk still runs as before.",
  },
  {
    title: "Keep a copy of the key",
    before: "This shows the key. Save the 44 characters between the quotes in two places that are not this server and not where its backups go. Then type clear, press Enter and close the window.",
    commands: `grep '^VAULT_KEY=' .env.deploy`,
    after: "Without the key nobody can ever read the kept passwords, not even with a backup.",
  },
  {
    title: "Restart the desk",
    before: "The desk is away for a short moment while it starts again.",
    commands: RESTART,
    after: RESTARTED,
  },
];
