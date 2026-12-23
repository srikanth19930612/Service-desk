// Phase 416: naming the browser of a sign-in, and the security contact file.
import { describe, expect, it } from "vitest";
import { deviceOf } from "@/lib/auth/devices";
import { securityContact, securityTxt } from "@/lib/security-contact";

const CHROME_WIN = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36";
const EDGE_WIN = `${CHROME_WIN} Edg/140.0.0.0`;
const SAFARI_IPHONE = "Mozilla/5.0 (iPhone; CPU iPhone OS 19_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/19.0 Mobile/15E148 Safari/604.1";
const FIREFOX_LINUX = "Mozilla/5.0 (X11; Linux x86_64; rv:141.0) Gecko/20100101 Firefox/141.0";
const CHROME_ANDROID = "Mozilla/5.0 (Linux; Android 16; Pixel 9) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Mobile Safari/537.36";

describe("the browser of a sign-in", () => {
  it("is named by browser and system", () => {
    expect(deviceOf(CHROME_WIN).label).toBe("Chrome on Windows");
    expect(deviceOf(EDGE_WIN).label).toBe("Edge on Windows");
    expect(deviceOf(SAFARI_IPHONE).label).toBe("Safari on iPhone or iPad");
    expect(deviceOf(FIREFOX_LINUX).label).toBe("Firefox on Linux");
    expect(deviceOf(CHROME_ANDROID).label).toBe("Chrome on Android");
  });

  it("stays the same through an update of the browser", () => {
    expect(deviceOf(CHROME_WIN.replace("140.0.0.0", "141.0.0.0")).key).toBe(deviceOf(CHROME_WIN).key);
    expect(deviceOf(EDGE_WIN).key).not.toBe(deviceOf(CHROME_WIN).key);
  });

  it("has a name even when nothing is told", () => {
    expect(deviceOf(null).label).toBe("An unknown browser");
    expect(deviceOf("curl/8.5.0").label).toBe("An unknown browser");
    expect(deviceOf(null).key).toMatch(/^[0-9a-f]{64}$/);
  });
});

describe("the security contact file", () => {
  const now = new Date("2027-01-10T15:30:00Z");

  it("is not there until a contact is named", () => {
    expect(securityTxt({}, now)).toBeNull();
    expect(securityTxt({ SECURITY_CONTACT: "  " }, now)).toBeNull();
  });

  it("names an email address or an https page, and when it ends", () => {
    expect(securityTxt({ SECURITY_CONTACT: "security@example.com", APP_URL: "https://desk.example.com/" }, now)).toBe(
      "Contact: mailto:security@example.com\nExpires: 2027-07-09T00:00:00.000Z\nPreferred-Languages: en\nCanonical: https://desk.example.com/.well-known/security.txt\n",
    );
    expect(securityContact("https://example.com/report")).toBe("https://example.com/report");
  });

  it("refuses anything else, so the file cannot be made to say more", () => {
    expect(securityContact("http://example.com/report")).toBeNull();
    expect(securityContact("javascript:alert(1)")).toBeNull();
    expect(securityContact("a@example.com\nContact: mailto:evil@example.org")).toBeNull();
    expect(securityContact("not a contact")).toBeNull();
  });
});