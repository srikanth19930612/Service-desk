// Admin guide, "Assets and CMDB setup": asset settings, product types, products, asset states, CI types.
import { test } from "@playwright/test";
import { pageAs } from "../helpers";
import { content, open, part } from "./lib";

test("assets and CMDB setup", async ({ browser }) => {
  const { page, context } = await pageAs(browser, "admin");
  try {
    await open(page, "/admin/asset-settings");
    await part(page, "asset-settings", content(page));

    await open(page, "/admin/lookups/products");
    await part(page, "products", content(page));

    await open(page, "/admin/lookups/ci-types");
    await part(page, "ci-types", content(page));
  } finally {
    await context.close();
  }
});
