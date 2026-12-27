// Phase 530: the frame of the pages before the desk (sign in, two-factor, forgotten and new
// password): one white card on dark grey, with the organisation's logo at the top. The card stays
// light in the dark theme too, so a logo drawn for paper is seen whole. Its colours are in
// globals.css (.sign-in-page, .sign-in-card).
import Image from "next/image";
import type { ReactNode } from "react";
import { instanceSettings, logoUrl } from "@/lib/instance";

export async function AuthFrame({ children }: { children: ReactNode }) {
  const { name, logo } = await instanceSettings();
  return (
    <main className="sign-in-page flex min-h-screen items-center justify-center px-4 py-6">
      <div className="sign-in-card w-full max-w-sm rounded-[1.375rem] p-6 sm:p-8">
        {logo ? (
          <Image src={logoUrl(logo)} alt="" width={192} height={40} unoptimized loading="eager" className="mb-5 h-10 w-auto max-w-[12rem] object-contain" />
        ) : (
          <span aria-hidden className="mb-5 flex h-10 w-10 items-center justify-center rounded-lg bg-indigo-600 text-lg font-semibold text-white">
            {name.trim().charAt(0).toUpperCase() || "S"}
          </span>
        )}
        {children}
      </div>
    </main>
  );
}
