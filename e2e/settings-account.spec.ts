import { test, expect } from "@playwright/test";
import { randomUUID } from "node:crypto";

test("requires authentication before mounting any personal section; settings retains MCP and logout", async ({ page, context }) => {
  const origin = "http://127.0.0.1:4173";
  await context.grantPermissions(["clipboard-read", "clipboard-write"], { origin });
  await page.goto("/");
  await expect(page.getByRole("button", { name: "Войти", exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "Настройки", exact: true })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Экспорт" })).toHaveCount(0);
  const email = `settings-${randomUUID()}@example.test`, password = "settings-test-password";
  await page.getByRole("button", { name: "Регистрация", exact: true }).click();
  await page.getByLabel("Электронная почта").fill(email);
  await page.locator('input[type=password]').fill(password);
  await page.getByRole("button", { name: "Создать аккаунт" }).click();
  await page.getByRole("button", { name: "Настройки", exact: true }).click();
  await expect(page.getByText(email, { exact: true })).toBeVisible();
  await expect(page.getByLabel("URL MCP")).toHaveValue(origin + "/mcp");
  await page.getByRole("button", { name: "Копировать URL" }).click();
  await expect.poll(() => page.evaluate(() => navigator.clipboard.readText())).toBe(origin + "/mcp");

  const otherTab = await context.newPage();
  await otherTab.goto("/");
  await expect(otherTab.getByRole("heading", { name: "Карта жизни" })).toBeVisible();
  await page.getByRole("button", { name: "Выйти", exact: true }).click();
  await expect(page.getByRole("button", { name: "Войти", exact: true })).toBeVisible();
  await expect(otherTab.getByRole("button", { name: "Войти", exact: true })).toBeVisible();
  await expect(page.getByLabel("URL MCP")).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Настройки", exact: true })).toHaveCount(0);
  await otherTab.close();

  await page.getByLabel("Электронная почта").fill(email);
  await page.locator('input[type=password]').fill("wrong-password");
  await page.getByRole("button", { name: "Войти", exact: true }).click();
  await expect(page.getByRole("alert")).toBeVisible();
  await expect(page.getByRole("button", { name: "Настройки", exact: true })).toHaveCount(0);
  await page.locator('input[type=password]').fill(password);
  await page.getByRole("button", { name: "Войти", exact: true }).click();
  await page.getByRole("button", { name: "Настройки", exact: true }).click();
  await expect(page.getByText(email, { exact: true })).toBeVisible();
  await page.reload();
  await page.getByRole("button", { name: "Настройки", exact: true }).click();
  await expect(page.getByRole("button", { name: "Выйти", exact: true })).toBeVisible();
  await expect(page.getByLabel("URL MCP")).toHaveValue(origin + "/mcp");
});

test("fails closed when initial session check is unavailable; retry works at 320px", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 700 });
  await page.route("**/api/auth/me", route => route.fulfill({ status: 503 }));
  await page.goto("/");
  await expect(page.getByRole("alert")).toContainText("Не удалось проверить сессию");
  await expect(page.getByRole("button", { name: "Настройки" })).toHaveCount(0);
  await page.unroute("**/api/auth/me");
  await page.getByRole("button", { name: "Повторить" }).click();
  await expect(page.getByRole("button", { name: "Войти", exact: true })).toBeVisible();
  await expect(page.getByLabel("Электронная почта")).toBeInViewport();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
});

test("production settings copy dedicated Vercel MCP URL, not SPA root", async ({ page, context }) => {
  const origin = "http://127.0.0.1:4173";
  await context.grantPermissions(["clipboard-read", "clipboard-write"], { origin });
  await page.goto("/");
  await page.getByRole("button", { name: "Регистрация", exact: true }).click();
  await page.getByLabel("Электронная почта").fill(`mcp-url-${randomUUID()}@example.test`);
  await page.locator('input[type=password]').fill("settings-test-password");
  await page.getByRole("button", { name: "Создать аккаунт" }).click();
  const site = "https://healthroadmap.vercel.app";
  const worker = "https://health-roadmap.plantcare-tami.workers.dev/mcp";
  await page.route("**/api/mcp/connections", route => route.fulfill({ json: {
    url: worker, frontendUrl: site + "/", fallbackUrl: site + "/mcp", connections: []
  } }));
  await page.getByRole("button", { name: "Настройки", exact: true }).click();
  await expect(page.getByLabel("URL MCP")).toHaveValue(site + "/mcp");
  await page.getByRole("button", { name: "Копировать URL", exact: true }).click();
  await expect.poll(() => page.evaluate(() => navigator.clipboard.readText())).toBe(site + "/mcp");
  await page.getByRole("button", { name: "Копировать резервный URL" }).click();
  await expect.poll(() => page.evaluate(() => navigator.clipboard.readText())).toBe(worker);
});
