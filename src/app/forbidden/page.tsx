import { headers } from "next/headers";
import Link from "next/link";
import { clientIp } from "@/lib/auth/client-ip";
import { getCurrentUser } from "@/lib/auth/session";

export default async function Forbidden() {
  // SEC-37: someone with Setup rights at an address they do not count from is told so, with the
  // address the server sees, which is what its owner needs to allow it.
  const away = (await getCurrentUser())?.setupAway;
  const ip = away ? clientIp((await headers()).get("x-forwarded-for")) : null;
  return (
    <main className="flex min-h-screen flex-col items-center justify-center gap-3 px-4 text-center">
      <h1 className="text-2xl font-semibold">You don&apos;t have access to this page</h1>
      {away ? (
        <p className="max-w-lg text-slate-600">
          Setup opens only from the addresses this server allows (the office or its VPN, for example), and you are {ip ? `at ${ip}` : "at an address it cannot see"}. If that address should be allowed, ask whoever runs the server.
        </p>
      ) : (
        <p className="text-slate-600">Ask an administrator to grant the required role.</p>
      )}
      <Link href="/" className="text-indigo-700 underline">
        Back to home
      </Link>
    </main>
  );
}
