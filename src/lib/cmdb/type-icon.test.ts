// Phase 407: the CMDB tree's icon per CI type, picked from the type's name.
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { CI_TYPE_ICONS, ciTypeIcon } from "./type-icon";

describe("a CI type's icon", () => {
  it("follows the name of the seeded types", () => {
    expect(ciTypeIcon("Infrastructure")).toBe("layers");
    expect(ciTypeIcon("Server CI")).toBe("server");
    expect(ciTypeIcon("Network device CI")).toBe("network");
    expect(ciTypeIcon("Database CI")).toBe("database");
    expect(ciTypeIcon("Storage CI")).toBe("hard-drive");
    expect(ciTypeIcon("Service")).toBe("workflow");
    expect(ciTypeIcon("Business service")).toBe("building");
    expect(ciTypeIcon("Application")).toBe("component");
  });

  it("takes the narrower meaning first, whatever the case", () => {
    expect(ciTypeIcon("DATABASE SERVER")).toBe("database");
    expect(ciTypeIcon("Application servers")).toBe("server");
    expect(ciTypeIcon("Core router")).toBe("router");
    expect(ciTypeIcon("Wi-Fi access points")).toBe("network");
    expect(ciTypeIcon("Laptops")).toBe("laptop");
    expect(ciTypeIcon("Mobile phones")).toBe("smartphone");
    expect(ciTypeIcon("Workstation")).toBe("monitor");
    expect(ciTypeIcon("Printers")).toBe("printer");
    expect(ciTypeIcon("Software licence")).toBe("key");
    expect(ciTypeIcon("Data center")).toBe("building");
    expect(ciTypeIcon("Cloud subscription")).toBe("globe");
    expect(ciTypeIcon("UPS")).toBe("plug");
    expect(ciTypeIcon("Support groups")).toBe("users");
  });

  it("matches whole words only, and falls back to the stack of boxes", () => {
    // "keyboard" is no key, "hostel" no host, "appliance" no app.
    for (const name of ["Keyboard", "Hostel", "Appliance", "Miscellaneous", "", "   "]) expect(ciTypeIcon(name)).toBe("boxes");
    expect(ciTypeIcon(null)).toBe("boxes");
    expect(ciTypeIcon(undefined)).toBe("boxes");
  });

  it("only ever answers an icon the tree can draw", () => {
    const source = readFileSync(fileURLToPath(new URL("../../components/tree-panel.tsx", import.meta.url)), "utf8");
    const block = source.slice(source.indexOf("const TREE_ICON"), source.indexOf("};", source.indexOf("const TREE_ICON")));
    const keys = new Set([...block.matchAll(/^\s+"?([a-z-]+)"?:/gm)].map((m) => m[1]));
    expect(keys.has("boxes")).toBe(true);
    expect(CI_TYPE_ICONS).toContain("boxes");
    for (const icon of CI_TYPE_ICONS) expect(keys.has(icon), icon).toBe(true);
  });
});
