import Image from "next/image";
import { logoUrl } from "@/lib/instance";

/** The instance's mark: its logo when one is set, else its first letter on the accent (console and portal). */
export function BrandMark({ name, logo, src }: { name: string; logo: Parameters<typeof logoUrl>[0] | null; /** Phase 503: another picture instead (a customer's logo). */ src?: string | null }) {
  const picture = src ?? (logo ? logoUrl(logo) : null);
  return picture ? (
    <Image src={picture} alt="" width={128} height={28} unoptimized className="h-7 w-auto max-w-[7rem] shrink-0 object-contain" />
  ) : (
    <span aria-hidden className="flex h-9 w-9 shrink-0 items-center justify-center rounded-md bg-indigo-600 text-[0.9375rem] font-extrabold text-white">
      {name.trim().charAt(0).toUpperCase() || "S"}
    </span>
  );
}
