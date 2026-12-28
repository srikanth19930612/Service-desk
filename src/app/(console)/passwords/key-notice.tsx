import Link from "next/link";

/** Phase 512: one line for the administrators until one of them says the safety copy is made. How is said in Setup. */
export function KeyNotice({ first }: { first: boolean }) {
  return (
    <p role="note" data-key-notice className="mb-2 text-[0.8125rem] text-amber-800">
      <strong className="font-semibold">{first ? "Before you add real passwords, make the safety copy of their key." : "The safety copy of the password key is not confirmed yet."}</strong>{" "}
      <Link href="/admin/password-manager#safety-copy" className="font-semibold underline">
        Show me how
      </Link>
    </p>
  );
}
