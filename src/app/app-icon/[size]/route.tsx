import { ImageResponse } from "next/og";
import { ACCENT_HEX, iconLogoUsable, iconSize, initialOf } from "@/lib/app-install";
import { accentOf } from "@/lib/appearance";
import { instanceSettings } from "@/lib/instance";
import { getSetting } from "@/lib/settings";
import { readStoredFile } from "@/lib/storage";

/**
 * Phase 346: the app's home-screen icon at 180, 192 or 512 pixels: the instance's logo on white
 * when it is a PNG or JPEG, else its first letter on the accent colour. `?maskable=1` keeps the
 * mark inside the middle 80%, which launchers may crop to a circle. Public, like the logo.
 */
export async function GET(request: Request, ctx: RouteContext<"/app-icon/[size]">) {
  const size = iconSize((await ctx.params).size);
  if (!size) return new Response("Not found", { status: 404 });
  const maskable = new URL(request.url).searchParams.get("maskable") === "1";
  const [instance, appearance] = await Promise.all([instanceSettings(), getSetting("appearance")]);
  const accent = ACCENT_HEX[accentOf(appearance.accent)];

  let logo: string | null = null;
  if (instance.logo && iconLogoUsable(instance.logo.mimeType)) {
    try {
      logo = `data:${instance.logo.mimeType};base64,${(await readStoredFile(instance.logo.storageKey)).toString("base64")}`;
    } catch {
      logo = null;
    }
  }
  // Room around the mark: the maskable safe zone, or a little air on an ordinary icon.
  const inner = Math.round(size * (maskable ? 0.6 : 0.78));

  const image = new ImageResponse(
    logo ? (
      <div style={{ width: "100%", height: "100%", display: "flex", alignItems: "center", justifyContent: "center", background: "#ffffff" }}>
        {/* eslint-disable-next-line @next/next/no-img-element -- drawn into a PNG, not a page */}
        <img src={logo} alt="" width={inner} height={inner} style={{ objectFit: "contain" }} />
      </div>
    ) : (
      <div
        style={{
          width: "100%",
          height: "100%",
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          background: accent,
          color: "#ffffff",
          fontSize: Math.round(inner * 0.62),
          fontWeight: 700,
        }}
      >
        {initialOf(instance.name)}
      </div>
    ),
    { width: size, height: size },
  );
  image.headers.set("Cache-Control", "public, max-age=3600");
  image.headers.set("X-Content-Type-Options", "nosniff");
  return image;
}
