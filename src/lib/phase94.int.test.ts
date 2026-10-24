// Phase 94: asset fields by product type. A type's own fields show (and are checked) only on
// assets of that type, after the fields for every asset.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createAsset, updateAsset } from "@/lib/assets/service";
import { db } from "@/lib/db";
import { assetFieldDefs } from "@/lib/record-fields";

const P = "INTP94 ";
const actor = { id: null, name: "P94 test", type: "system" as const };
let laptopType = "";
let printerType = "";
let laptop = "";
let printer = "";

async function cleanup() {
  const assets = await db.asset.findMany({ where: { name: { startsWith: P } }, select: { id: true } });
  await db.auditLog.deleteMany({ where: { entityId: { in: assets.map((a) => a.id) } } });
  await db.asset.deleteMany({ where: { id: { in: assets.map((a) => a.id) } } });
  await db.recordField.deleteMany({ where: { key: { startsWith: "intp94_" } } });
  await db.product.deleteMany({ where: { name: { startsWith: P } } });
  await db.productType.deleteMany({ where: { name: { startsWith: P } } });
}

beforeAll(async () => {
  await cleanup();
  laptopType = (await db.productType.create({ data: { name: `${P}Laptop` } })).id;
  printerType = (await db.productType.create({ data: { name: `${P}Printer` } })).id;
  laptop = (await db.product.create({ data: { name: `${P}ThinkPad`, productTypeId: laptopType } })).id;
  printer = (await db.product.create({ data: { name: `${P}LaserJet`, productTypeId: printerType } })).id;
  await db.recordField.createMany({
    data: [
      { module: "ASSET", key: "intp94_barcode", label: "P94 Barcode" },
      { module: "ASSET", key: "intp94_ram", label: "P94 RAM", productTypeId: laptopType, required: true },
      { module: "ASSET", key: "intp94_toner", label: "P94 Toner", productTypeId: printerType, required: true },
    ],
  });
});

afterAll(async () => {
  await cleanup();
  await db.$disconnect();
});

const keys = async (typeId: string | null) => (await assetFieldDefs(typeId)).map((d) => d.key).filter((k) => k.startsWith("intp94_"));

describe("asset fields by product type", () => {
  it("are those for every asset, then the type's own", async () => {
    expect(await keys(null)).toEqual(["intp94_barcode"]);
    expect(await keys(laptopType)).toEqual(["intp94_barcode", "intp94_ram"]);
    expect(await keys(printerType)).toEqual(["intp94_barcode", "intp94_toner"]);
  });

  it("are read and checked for the type the form showed", async () => {
    await expect(createAsset({ name: `${P}A`, productId: laptop }, actor, undefined, { custom: { intp94_barcode: "B1" }, customType: laptopType })).rejects.toThrow("Check the highlighted fields.");
    const a = await createAsset({ name: `${P}A`, productId: laptop }, actor, undefined, { custom: { intp94_barcode: "B1", intp94_ram: "16 GB" }, customType: laptopType });
    expect(a.customFields).toMatchObject({ intp94_barcode: "B1", intp94_ram: "16 GB" });
  });

  it("take only the fields for every asset when the form showed another type, or none", async () => {
    // The printer's fields were shown, but the asset is a laptop: its mandatory RAM does not block.
    const b = await createAsset({ name: `${P}B`, productId: laptop }, actor, undefined, { custom: { intp94_barcode: "B2", intp94_toner: "Black" }, customType: printerType });
    expect(b.customFields).toEqual({ intp94_barcode: "B2" });
    const c = await createAsset({ name: `${P}C`, productId: printer }, actor, undefined, { custom: { intp94_barcode: "B3" } });
    expect(c.customFields).toEqual({ intp94_barcode: "B3" });
    // Moving an asset to another type keeps its stored values and asks for nothing new.
    const moved = await updateAsset(b.id, { productId: printer }, actor, undefined, { custom: { intp94_barcode: "B2" }, customType: laptopType });
    expect(moved.productId).toBe(printer);
    expect((await db.asset.findUniqueOrThrow({ where: { id: b.id } })).customFields).toEqual({ intp94_barcode: "B2" });
  });

  it("belong to asset fields only", async () => {
    await expect(db.recordField.create({ data: { module: "PROBLEM", key: "intp94_bad", label: "P94 bad", productTypeId: laptopType } })).rejects.toThrow();
  });
});
