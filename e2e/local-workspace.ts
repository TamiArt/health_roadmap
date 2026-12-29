import { expect, type Page } from "@playwright/test";
import { randomUUID } from "node:crypto";

// Local-domain regression tests use a real authenticated account, with the
// cloud sync transport deliberately unavailable to isolate IndexedDB behavior.
// Dedicated sync and MCP suites exercise the real server without interception.
export async function openLocalWorkspace(page: Page) {
  await page.context().route("**/api/sync/status", route => route.fulfill({ status: 503, json: { error: "Local test: sync unavailable" } }));
  const response = await page.request.post("http://127.0.0.1:4173/api/auth/register", {
    headers: { Origin: "http://127.0.0.1:4173" },
    data: { email: `local-${randomUUID()}@example.test`, password: "local-test-password-2026" },
  });
  expect(response.status()).toBe(201);
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "Карта жизни", exact: true })).toBeVisible();
}

export async function openAccountPanel(page: Page) {
  const toggle = page.getByRole("button", { name: "Аккаунт и синхронизация" });
  await expect(toggle).toBeVisible();
  if (await toggle.getAttribute("aria-expanded") !== "true") await toggle.click();
}
