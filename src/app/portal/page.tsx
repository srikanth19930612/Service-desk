import { UserMenu } from "@/components/user-menu";
import { requireUser } from "@/lib/auth/session";

export default async function PortalHome() {
  const user = await requireUser();
  return (
    <div className="min-h-screen">
      <header className="border-b border-slate-200 bg-white">
        <div className="mx-auto flex h-14 max-w-5xl items-center justify-between px-4">
          <span className="font-semibold text-indigo-700">SVNT Help Center</span>
          <UserMenu name={user.name} email={user.email} />
        </div>
      </header>
      <main className="mx-auto max-w-5xl px-4 py-10">
        <h1 className="text-2xl font-semibold">How can we help, {user.name}?</h1>
        <p className="mt-2 text-slate-600">The self-service portal arrives with Stage 2.</p>
      </main>
    </div>
  );
}
