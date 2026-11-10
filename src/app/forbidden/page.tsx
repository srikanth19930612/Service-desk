import Link from "next/link";

export default function Forbidden() {
  return (
    <main className="flex min-h-screen flex-col items-center justify-center gap-3 px-4 text-center">
      <h1 className="text-2xl font-semibold">You don&apos;t have access to this page</h1>
      <p className="text-slate-600">Ask an administrator to grant the required role.</p>
      <Link href="/" className="text-indigo-700 underline">
        Back to home
      </Link>
    </main>
  );
}
