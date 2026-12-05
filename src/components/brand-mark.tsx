import Image from "next/image";
import { logoUrl } from "@/lib/instance";

/** The instance's mark: its logo when one is set, else its first letter on the accent (console and portal). */
export function BrandMark({ name, logo }: { name: string; logo: Parameters<typeof logoUrl>[0] | null }) {
  return logo ? (
    <Image src={logoUrl(logo)} alt="" width={128} height={28} unoptimized className="h-7 w-auto max-w-[7rem] shrink-0 object-contain" />
  ) : (
    <span aria-hidden className="flex h-9 w-9 shrink-0 items-center justify-center rounded-[0.75rem] bg-linear-to-br from-indigo-600 to-indigo-400 text-[0.9375rem] font-extrabold text-white">
      {name.trim().charAt(0).toUpperCase() || "S"}
    </span>
  );
}
