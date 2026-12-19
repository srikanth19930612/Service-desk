import { headers } from "next/headers";
import Link from "next/link";
import { StatusPage, statusActionMain } from "@/components/status-page";
import { clientIp } from "@/lib/auth/client-ip";
import { getCurrentUser } from "@/lib/auth/session";

export default async function Forbidden() {
  // SEC-37: someone with Setup rights at an address they do not count from is told so, with the
  // address the server sees, which is what its owner needs to allow it.
  const away = (await getCurrentUser())?.setupAway;
  const ip = away ? clientIp((await headers()).get("x-forwarded-for")) : null;
  return (
    <StatusPage
      full
      title="You don't have access to this page"
      actions={
        <Link href="/" className={statusActionMain}>
          Back to home
        </Link>
      }
    >
      {away ? (
        <p>
          Setup opens only from the addresses this server allows (the office or its VPN, for example), and you are {ip ? `at ${ip}` : "at an address it cannot see"}. If that address should be allowed, ask whoever runs the server.
        </p>
      ) : (
        <p>Ask an administrator to grant the required role.</p>
      )}
    </StatusPage>
  );
}