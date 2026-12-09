// Phase 346: the desk as an installable app. The manifest takes the portal's title (else the
// instance's name); the icon route serves only its three sizes, drawing the logo when one is set;
// the service worker caches nothing and answers a failed page load with an offline page in which
// the desk's name is escaped; the manifest, icons and worker are reachable without signing in.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { NextRequest } from "next/server";
import { GET as iconGET } from "@/app/app-icon/[size]/route";
import manifest from "@/app/manifest";
import { GET as swGET } from "@/app/sw.js/route";
import { appName, iconSize, offlineHtml, serviceWorkerSource, shortName } from "@/lib/app-install";
import { db } from "@/lib/db";
import { getSetting, saveSetting, type SettingValue } from "@/lib/settings";
import { removeFiles, saveBuffer } from "@/lib/storage";
import { proxy } from "@/proxy";

// A 1x1 red PNG.
const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8DwHwAFBQIAX8jx0gAAAABJRU5ErkJggg==", "base64");
const PNG_SIGNATURE = [0x89, 0x50, 0x4e, 0x47];

let portal: SettingValue<"portal">;
let instance: SettingValue<"instance">;
const icon = (size: string, maskable = false) =>
  iconGET(new Request(`http://localhost/app-icon/${size}${maskable ? "?maskable=1" : ""}`), { params: Promise.resolve({ size }) } as never);
const bytes = async (r: Response) => new Uint8Array(await r.arrayBuffer());

beforeAll(async () => {
  [portal, instance] = await Promise.all([getSetting("portal"), getSetting("instance")]);
});

afterAll(async () => {
  await saveSetting("portal", portal);
  await saveSetting("instance", instance);
  await db.$disconnect();
});

describe("names and sizes", () => {
  it("names the app after the portal title, else the instance, and shortens it at a word", () => {
    expect(appName("Help Center", "SVNT Service Desk")).toBe("Help Center");
    expect(appName("  ", "SVNT Service Desk")).toBe("SVNT Service Desk");
    expect(shortName("SVNT Service Desk")).toBe("SVNT Service");
    expect(shortName("Helpdesk")).toBe("Helpdesk");
    expect(shortName("Supercalifragilistic desk")).toBe("Supercalifra");
  });

  it("serves only 180, 192 and 512 pixel icons", () => {
    expect([iconSize("180"), iconSize("192"), iconSize("512")]).toEqual([180, 192, 512]);
    for (const raw of ["100", "0192", "192.0", "1e3", "", "512px"]) expect(iconSize(raw)).toBeNull();
  });
});

describe("the offline page and the service worker", () => {
  it("escapes the desk's name in the offline page", () => {
    const html = offlineHtml(`<script>alert(1)</script> & "Desk"`);
    expect(html).not.toContain("<script>");
    expect(html).toContain("&lt;script&gt;alert(1)&lt;/script&gt; &amp; &quot;Desk&quot;");
  });

  it("is valid script that handles only page loads and caches nothing", () => {
    const src = serviceWorkerSource("Desk");
    expect(() => new Function(src)).not.toThrow();
    expect(src).toContain(`req.mode !== "navigate"`);
    expect(src).not.toMatch(/caches\.|cache\.put|CacheStorage/);
  });

  it("is served from /sw.js as script, never cached, with the portal's escaped title", async () => {
    await saveSetting("portal", { ...portal, title: `Help <b>Center</b>` });
    const res = await swGET();
    expect(res.headers.get("Content-Type")).toBe("application/javascript; charset=utf-8");
    expect(res.headers.get("Cache-Control")).toContain("no-store");
    const text = await res.text();
    expect(text).toContain("Help &lt;b&gt;Center&lt;/b&gt;");
    expect(text).not.toContain("<b>");
  });
});

describe("the manifest", () => {
  it("opens at / as a standalone app named after the portal, with its three icons", async () => {
    await saveSetting("portal", { ...portal, title: "Help Center" });
    const m = await manifest();
    expect(m).toMatchObject({ name: "Help Center", short_name: "Help Center", start_url: "/", scope: "/", display: "standalone" });
    expect(m.icons?.map((i) => [i.src, i.sizes, i.purpose])).toEqual([
      ["/app-icon/192", "192x192", "any"],
      ["/app-icon/512", "512x512", "any"],
      ["/app-icon/512?maskable=1", "512x512", "maskable"],
    ]);
    await saveSetting("portal", { ...portal, title: "" });
    expect((await manifest()).name).toBe(instance.name);
  });
});

describe("the icons", () => {
  it("draws a PNG of each size, refuses others, and uses the logo when one is set", async () => {
    await saveSetting("instance", { ...instance, logo: null });
    const letter = await icon("192");
    expect(letter.status).toBe(200);
    expect(letter.headers.get("Content-Type")).toBe("image/png");
    const letterBytes = await bytes(letter);
    expect([...letterBytes.slice(0, 4)]).toEqual(PNG_SIGNATURE);
    expect((await icon("100")).status).toBe(404);
    expect((await icon("0192")).status).toBe(404);

    // The maskable icon leaves more room around the mark.
    expect(Buffer.compare(Buffer.from(await bytes(await icon("192", true))), Buffer.from(letterBytes))).not.toBe(0);

    const stored = await saveBuffer("p346-logo.png", "image/png", PNG);
    try {
      await saveSetting("instance", { ...instance, logo: { storageKey: stored.storageKey, mimeType: "image/png" } });
      const withLogo = await bytes(await icon("192"));
      expect([...withLogo.slice(0, 4)]).toEqual(PNG_SIGNATURE);
      expect(Buffer.compare(Buffer.from(withLogo), Buffer.from(letterBytes))).not.toBe(0);
      // A logo type the renderer cannot draw falls back to the letter.
      await saveSetting("instance", { ...instance, logo: { storageKey: stored.storageKey, mimeType: "image/webp" } });
      expect(Buffer.compare(Buffer.from(await bytes(await icon("192"))), Buffer.from(letterBytes))).toBe(0);
    } finally {
      await saveSetting("instance", instance);
      await removeFiles([stored]);
    }
  });
});

describe("the proxy", () => {
  it("lets the browser fetch the manifest, the icons and the worker without signing in, and nothing else", () => {
    for (const p of ["/manifest.webmanifest", "/app-icon/192", "/sw.js"]) expect(proxy(new NextRequest(`http://localhost${p}`)).status).toBe(200);
    for (const p of ["/portal/install", "/sw.jsx", "/app-iconic"]) expect(proxy(new NextRequest(`http://localhost${p}`)).status).toBe(307);
  });

  it("allows the service worker and the manifest from the desk itself only", () => {
    const csp = proxy(new NextRequest("http://localhost/login")).headers.get("Content-Security-Policy")!;
    expect(csp).toContain("worker-src 'self'");
    expect(csp).toContain("manifest-src 'self'");
  });
});
