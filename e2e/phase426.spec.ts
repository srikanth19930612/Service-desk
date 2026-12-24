import { randomBytes } from "node:crypto";
import { expect, test } from "@playwright/test";
import { E2E_ADMIN_EMAIL } from "./fixtures";
import { signIn } from "./helpers";

// Phase 426 and 427: an administrator makes an API key in Setup and sees it once; another system
// then reads and raises requests and reports alarms with it, without any sign-in cookie; a
// revoked key opens nothing.

const run = randomBytes(4).toString("hex");
const name = `E2E P426 ${run}`;
const source = `e2e-p426-${run}`;

test("a key made in Setup opens the API for another system, until it is revoked", async ({ page, request }) => {
  test.setTimeout(180_000);
  const auth = (key: string) => ({ headers: { Authorization: `Bearer ${key}` } });

  // Without a key the API answers in its own words, not with the sign-in page.
  const closed = await request.get("/api/v1/me", { maxRedirects: 0 });
  expect(closed.status()).toBe(401);
  expect((await closed.json()).error.code).toBe("unauthorized");

  await signIn(page, E2E_ADMIN_EMAIL, process.env.E2E_ADMIN_PASSWORD!);
  await page.goto("/admin/api-keys");
  await expect(page.getByRole("heading", { name: "API keys", level: 1 })).toBeVisible();
  const form = page.locator("[data-key-form]");
  // A key that may do nothing is not made.
  await form.getByLabel("Name").fill(name);
  await form.getByLabel("Acts as").selectOption({ label: await form.getByLabel("Acts as").locator("option", { hasText: E2E_ADMIN_EMAIL }).first().innerText() });
  await form.getByRole("button", { name: "Create key" }).click();
  await expect(form).toContainText("Tick what the key may do.");
  await expect(page.locator("[data-api-key]").filter({ hasText: name })).toHaveCount(0);

  await form.getByLabel("Name").fill(name);
  await form.getByLabel("Acts as").selectOption({ label: await form.getByLabel("Acts as").locator("option", { hasText: E2E_ADMIN_EMAIL }).first().innerText() });
  for (const may of ["Read requests", "Create requests and add notes", "Report alarms that open requests"]) await form.getByLabel(may).check();
  await form.getByRole("button", { name: "Create key" }).click();
  const shown = page.locator("[data-new-key]");
  await expect(shown).toContainText("Copy it now: it is not shown again.");
  const key = await shown.getByLabel("The new key").inputValue();
  expect(key).toMatch(/^sdk_[A-Za-z0-9]{8}_[A-Za-z0-9]{40}$/);
  const row = page.locator(`[data-api-key="${key.slice(0, 12)}"]`);
  await expect(row).toContainText(name);
  await expect(row).toContainText("Never");

  // The other system: no cookie, only the key.
  const me = await request.get("/api/v1/me", auth(key));
  expect(me.status()).toBe(200);
  expect((await me.json()).data).toMatchObject({ key: name, starts_with: key.slice(0, 12), scopes: ["requests.read", "requests.write", "alarms"] });

  const made = await request.post("/api/v1/requests", { ...auth(key), data: { subject: `${name} The reception printer is out of toner`, description: "Raised by the website form." } });
  expect(made.status()).toBe(201);
  const raised = (await made.json()).data as { number: number; ref: string };
  const read = await request.get(`/api/v1/requests/${raised.number}`, auth(key));
  expect((await read.json()).data).toMatchObject({ ref: raised.ref, description: "Raised by the website form.", open: true });
  expect((await request.post(`/api/v1/requests/${raised.number}/notes`, { ...auth(key), data: { text: "Toner ordered." } })).status()).toBe(201);

  const alarm = { source, key: "core-switch/uplink", state: "problem", title: "Uplink down", severity: "critical" };
  const first = await request.post("/api/v1/alarms", { ...auth(key), data: alarm });
  expect(first.status()).toBe(201);
  const opened = (await first.json()).data.request as { number: number };
  const again = await request.post("/api/v1/alarms", { ...auth(key), data: alarm });
  expect(again.status()).toBe(200);
  expect((await again.json()).data).toMatchObject({ opened: false, count: 2, request: { number: opened.number } });
  expect((await request.post("/api/v1/alarms", { ...auth(key), data: { ...alarm, state: "resolved" } })).status()).toBe(200);

  // The desk shows what the other system did, like any other request.
  await page.goto(`/requests/${raised.number}`);
  await expect(page.getByRole("heading", { name: new RegExp(`${name} The reception printer is out of toner`) })).toBeVisible();
  await expect(page.getByText("Toner ordered.")).toBeVisible();
  await page.goto(`/requests/${opened.number}`);
  await expect(page.getByRole("heading", { name: new RegExp(`\\[${source}\\] Uplink down`) })).toBeVisible();
  await expect(page.getByText("The alarm cleared: Uplink down")).toBeVisible();

  // Setup never shows the key again, says when it was used, and can stop it.
  await page.goto("/admin/api-keys");
  expect(await page.content()).not.toContain(key.slice(13));
  await expect(row).not.toContainText("Never");
  page.once("dialog", (d) => d.accept());
  await row.getByRole("button", { name: "Revoke" }).click();
  await expect(row).toContainText("Revoked");
  await expect(row.getByRole("button", { name: "Revoke" })).toHaveCount(0);
  expect((await request.get("/api/v1/me", auth(key))).status()).toBe(401);
  expect((await request.post("/api/v1/alarms", { ...auth(key), data: alarm })).status()).toBe(401);

  // The audit log has the key's making and its end, by how it starts, never the key.
  await page.goto("/admin/audit-log");
  expect(await page.content()).not.toContain(key.slice(13));
});
