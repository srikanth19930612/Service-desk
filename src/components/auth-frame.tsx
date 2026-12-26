// Phase 446: the frame of the pages before the desk (sign in, two-factor, forgotten and new
// password): a ticket. Its stub carries the organisation's logo and the desk's name, and stays light
// in the dark theme too, so a logo drawn for paper is seen whole. The form is the other part.
// The look of the paper is in globals.css (.ticket).
import Image from "next/image";
import type { ReactNode } from "react";
import { instanceSettings, logoUrl } from "@/lib/instance";

export async function AuthFrame({ children }: { children: ReactNode }) {
  const { name, logo } = await instanceSettings();
  return (
    <main className="flex min-h-screen items-center justify-center bg-sd-hero-from px-4 py-6 sm:px-6 sm:py-10">
      <div className="ticket grid w-full max-w-[26rem] lg:max-w-[58rem] lg:grid-cols-[20rem_minmax(0,1fr)]">
        <div className="ticket-stub flex items-center gap-4 px-6 py-5 sm:px-8 lg:flex-col lg:items-start lg:justify-between lg:p-10">
          {logo ? (
            <Image src={logoUrl(logo)} alt="" width={224} height={64} unoptimized className="h-10 w-auto max-w-[8rem] object-contain lg:h-16 lg:max-w-[14rem]" />
          ) : (
            <span aria-hidden className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-indigo-600 text-lg font-semibold text-white lg:h-14 lg:w-14 lg:text-2xl">
              {name.trim().charAt(0).toUpperCase() || "S"}
            </span>
          )}
          <div className="min-w-0">
            <p className="ticket-name text-xl font-semibold leading-tight tracking-[-0.03em] [overflow-wrap:anywhere] lg:text-[2.5rem] lg:leading-[1.05]">{name}</p>
            <p className="ticket-line mt-4 hidden text-[0.9375rem] leading-relaxed lg:block">Report a problem, see where it stands, and reply to the people working on it.</p>
          </div>
        </div>
        <div className="ticket-body flex items-center px-6 py-8 sm:px-8 lg:min-h-[34rem] lg:px-16 lg:py-12">
          <div className="mx-auto w-full max-w-[23rem]">{children}</div>
        </div>
      </div>
    </main>
  );
}
