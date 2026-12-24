import { ConfirmButton } from "@/components/action-form";
import { Badge, Card, PageHeader, Table, Td } from "@/components/ui";
import { API_SCOPES, isScope, KEY_LIFE, keyState } from "@/lib/api/keys";
import { requireAdmin } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { formatDateTime } from "@/lib/time";
import { revokeKey } from "./actions";
import { KeyForm } from "./key-form";

const STATE = { active: null, revoked: { label: "Revoked", color: "#94a3b8" }, expired: { label: "Ended", color: "#b45309" } } as const;

export default async function ApiKeysPage() {
  await requireAdmin("admin.users");
  const [keys, people] = await Promise.all([
    db.apiKey.findMany({ orderBy: [{ revokedAt: { sort: "asc", nulls: "first" } }, { createdAt: "desc" }], include: { user: { select: { name: true, isActive: true } } } }),
    db.user.findMany({ where: { userType: "TECHNICIAN", isActive: true }, orderBy: { name: "asc" }, select: { id: true, name: true, email: true } }),
  ]);
  const base = (process.env.APP_URL ?? "").trim().replace(/\/+$/, "") || "https://your-desk";
  return (
    <div className="space-y-4">
      <PageHeader
        title="API keys"
        description="A key lets another system, such as a monitoring tool or a website form, read and raise requests without a person signing in. Each key acts as one technician and can do no more than they may. With no keys, the API answers no one."
      />
      <Table head={["Name", "Starts with", "Acts as", "May", "Made", "Last used", "Ends", ""]} empty="No keys: the API is closed.">
        {keys.map((k) => {
          const state = STATE[keyState(k)];
          return (
            <tr key={k.id} data-api-key={k.prefix}>
              <Td>
                {k.name} {state ? <Badge color={state.color}>{state.label}</Badge> : null}
              </Td>
              <Td className="font-mono text-xs">{k.prefix}</Td>
              <Td>
                {k.user.name} {k.user.isActive ? null : <Badge color="#b45309">Inactive</Badge>}
              </Td>
              <Td>{k.scopes.map((s) => (isScope(s) ? API_SCOPES[s] : s)).join("; ")}</Td>
              <Td className="whitespace-nowrap">{formatDateTime(k.createdAt)}</Td>
              <Td className="whitespace-nowrap">{k.lastUsedAt ? `${formatDateTime(k.lastUsedAt)}${k.lastUsedIp ? ` from ${k.lastUsedIp}` : ""}` : "Never"}</Td>
              <Td className="whitespace-nowrap">{k.expiresAt ? formatDateTime(k.expiresAt) : "No end date"}</Td>
              <Td className="text-right whitespace-nowrap">
                {k.revokedAt ? null : <ConfirmButton action={revokeKey.bind(null, k.id)} label="Revoke" confirm={`Revoke "${k.name}"? Whatever uses it stops working at once, and it cannot be turned back on.`} variant="ghost" />}
              </Td>
            </tr>
          );
        })}
      </Table>
      <Card className="p-4">
        <h2 className="mb-3 font-semibold">Create a key</h2>
        <KeyForm
          people={people.map((p) => ({ value: p.id, label: `${p.name} (${p.email})` }))}
          scopes={Object.entries(API_SCOPES).map(([value, label]) => ({ value, label }))}
          lives={Object.entries(KEY_LIFE).map(([value, label]) => ({ value, label }))}
        />
      </Card>
      <Card className="space-y-2 p-4 text-[0.875rem] text-sd-text">
        <h2 className="font-semibold">Using a key</h2>
        <p>
          Send the key with every call, in the header <code className="font-mono text-[0.8125rem]">Authorization: Bearer &lt;key&gt;</code>, over HTTPS only. Keep it where passwords are kept: whoever holds it can do what the key may do.
        </p>
        <ul className="list-disc space-y-1 pl-5">
          <li>
            <code className="font-mono text-[0.8125rem]">GET {base}/api/v1/me</code>: checks that a key works.
          </li>
          <li>
            <code className="font-mono text-[0.8125rem]">GET {base}/api/v1/requests</code> and <code className="font-mono text-[0.8125rem]">/api/v1/requests/&lt;number&gt;</code>: read requests.
          </li>
          <li>
            <code className="font-mono text-[0.8125rem]">POST {base}/api/v1/requests</code>: raise a request; <code className="font-mono text-[0.8125rem]">POST /api/v1/requests/&lt;number&gt;/notes</code>: add a note.
          </li>
          <li>
            <code className="font-mono text-[0.8125rem]">POST {base}/api/v1/alarms</code>: a monitoring system reports a problem, which opens one request, or that it has cleared.
          </li>
        </ul>
        <p className="text-sd-muted">The fields of each call are in docs/API.md. A key makes at most 120 calls a minute, and its alarms open at most 30 requests an hour.</p>
      </Card>
    </div>
  );
}