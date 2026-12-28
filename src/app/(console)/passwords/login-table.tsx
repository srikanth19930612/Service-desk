"use client";

// Phase 512: the logins of one type at one site. Each line has its password (Show, Copy) and, under a
// drop-down of its own, the last five passwords before it and a box to change it.
import Link from "next/link";
import { useState } from "react";
import { ChevronDown } from "lucide-react";
import { ActionForm, FieldError } from "@/components/action-form";
import { Badge, cx, Table, Td } from "@/components/ui";
import { kindLabel } from "@/lib/vault/kinds";
import { changePasswordAction } from "./actions";
import { PasswordInput, SecretButtons } from "./vault-ui";

export type LoginRow = {
  id: string;
  name: string;
  hostname: string | null;
  address: string | null;
  username: string | null;
  changed: string | null;
  due: boolean;
  previous: { version: number; from: string; until: string; by: string | null }[];
  mayReveal: boolean;
  mayEdit: boolean;
};

// Where the page is narrow the two stand one under the other, so neither slides off the edge.
const toggle = "inline-flex h-9 md:max-[1439px]:h-7 items-center gap-1 rounded px-2 md:max-[1023px]:px-1 text-[0.8125rem] font-semibold text-indigo-700 hover:bg-indigo-50";

export function LoginTable({ rows, unlocked, withKind }: { rows: LoginRow[]; unlocked: boolean; /** The kind by login, when a table holds several. */ withKind?: Record<string, string> }) {
  const [open, setOpen] = useState<{ id: string; what: "previous" | "change" } | null>(null);
  const press = (id: string, what: "previous" | "change") => setOpen((o) => (o?.id === id && o.what === what ? null : { id, what }));
  return (
    // On a laptop the host name stands under the name, on a tablet the IP address and the user name too, so a
    // line needs no scrolling sideways.
    <div className="[&_td]:!px-3 [&_th]:!px-3 md:max-[1023px]:[&_td]:!px-2 md:max-[1023px]:[&_th]:!px-2 [&_td:first-child]:!pl-4 [&_th:first-child]:!pl-4 md:max-[1535px]:[&_tr>*:nth-child(2)]:hidden md:max-[1023px]:[&_tr>*:nth-child(3)]:hidden md:max-[1023px]:[&_tr>*:nth-child(4)]:hidden">
    <Table flush head={["Name", "Host name", "IP address", "User name", "Password", <span key="more" className="sr-only">More</span>]}>
      {rows.flatMap((r) => {
        const shown = open?.id === r.id ? open.what : null;
        return [
          <tr key={r.id} data-login={r.id}>
            <Td className="min-w-36 md:max-[1023px]:min-w-28 md:max-[1023px]:[overflow-wrap:anywhere]">
              <Link href={`/passwords/${r.id}`} className="font-semibold text-sd-title hover:text-indigo-700 hover:underline">
                {r.name}
              </Link>
              {r.hostname ? <span className="hidden text-xs text-sd-muted md:max-[1535px]:block">{r.hostname}</span> : null}
              {[r.address, r.username].map((v, i) => (v ? <span key={i} className="hidden text-xs text-sd-muted md:max-[1023px]:block">{v}</span> : null))}
              {withKind ? <span className="block text-xs text-sd-muted">{kindLabel(withKind[r.id])}</span> : null}
              {r.due ? (
                <span className="mt-1 block">
                  <Badge color="#d97706">Change due</Badge>
                </span>
              ) : null}
            </Td>
            <Td className="whitespace-nowrap">{r.hostname ?? "—"}</Td>
            <Td className="whitespace-nowrap tabular-nums">{r.address ?? "—"}</Td>
            <Td className="break-words">{r.username ?? "—"}</Td>
            <Td className="whitespace-nowrap !py-1.5">
              <SecretButtons id={r.id} canReveal={r.mayReveal} unlocked={unlocked} name={r.name} inRow />
            </Td>
            <Td className="whitespace-nowrap !py-1.5 text-right">
              <span className="inline-flex items-center md:max-[1439px]:flex-col md:max-[1439px]:items-end">
                {r.previous.length ? (
                  <button type="button" aria-expanded={shown === "previous"} aria-label={`Previous passwords of ${r.name}: ${r.previous.length}`} onClick={() => press(r.id, "previous")} className={toggle}>
                    Previous {r.previous.length}
                    <ChevronDown aria-hidden className={cx("h-4 w-4 transition-transform", shown === "previous" && "rotate-180")} />
                  </button>
                ) : null}
                {r.mayEdit ? (
                  <button type="button" aria-expanded={shown === "change"} aria-label={`Change the password of ${r.name}`} onClick={() => press(r.id, "change")} className={toggle}>
                    Change
                  </button>
                ) : null}
              </span>
            </Td>
          </tr>,
          shown ? (
            <tr key={`${r.id}-more`} data-login-more={r.id} className="bg-slate-50 hover:!bg-slate-50">
              <td colSpan={6} className="px-4 py-3">
                {shown === "previous" ? <Previous row={r} unlocked={unlocked} /> : <Change row={r} unlocked={unlocked} onDone={() => setOpen({ id: r.id, what: "previous" })} />}
              </td>
            </tr>
          ) : null,
        ];
      })}
    </Table>
    </div>
  );
}

/** The passwords before the one in use, newest first: when each was in use, and who set it. */
function Previous({ row, unlocked }: { row: LoginRow; unlocked: boolean }) {
  return (
    <div>
      <p className="mb-2 text-[0.8125rem] text-sd-muted">
        <span className="font-semibold text-sd-title">Previous passwords of {row.name}.</span>
        {row.changed ? ` The one in use was set on ${row.changed}.` : ""}
      </p>
      <ul className="divide-y divide-sd-border rounded border border-sd-border bg-white">
        {row.previous.map((p) => (
          <li key={p.version} data-version={p.version} className="flex flex-wrap items-center gap-x-5 gap-y-1 px-3 py-1.5 text-[0.8125rem]">
            <span className="w-52 tabular-nums">
              {p.from} to {p.until}
            </span>
            <span className="min-w-32 flex-1 text-sd-muted">{p.by ? `Set by ${p.by}` : ""}</span>
            <SecretButtons id={row.id} version={p.version} canReveal={row.mayReveal} unlocked={unlocked} name={`${row.name}, ${p.from} to ${p.until}`} inRow />
          </li>
        ))}
      </ul>
    </div>
  );
}

function Change({ row, unlocked, onDone }: { row: LoginRow; unlocked: boolean; onDone: () => void }) {
  if (!unlocked) return <p className="text-[0.8125rem] text-sd-text">Type the 6-digit code from your phone app at the top of the page first.</p>;
  return (
    <ActionForm
      action={async (state, form) => {
        const result = await changePasswordAction(row.id, state, form);
        if (result?.ok) onDone();
        return result;
      }}
      submitLabel="Save the new password"
      className="max-w-xl space-y-3"
    >
      <label htmlFor={`new-${row.id}`} className="block text-[0.8125rem] font-semibold text-sd-title">
        New password for {row.name}
      </label>
      <PasswordInput id={`new-${row.id}`} />
      <FieldError name="password" />
      <p className="text-xs text-sd-muted">The password in use now moves to Previous passwords. Change it on the device too: the desk only remembers it.</p>
    </ActionForm>
  );
}
