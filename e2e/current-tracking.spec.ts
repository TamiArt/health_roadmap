import { test, expect } from "@playwright/test";

test("tracks sparse entries by date and time, edits and deletes", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Отслеживаю сейчас" }).click();
  await expect(page.getByRole("heading", { name: "Отслеживаю сейчас" })).toBeVisible();
  const form = page.locator("#tracking-form");
  await form.getByLabel("Дата").fill("2026-12-28");
  await form.getByLabel("Время", { exact: true }).fill("08:30");
  await form.getByRole("button", { name: "Добавить запись" }).click();
  await expect(form.getByRole("alert")).toBeVisible();
  await form.getByLabel("Температура, °C").fill("36,8");
  await form.getByRole("button", { name: "Добавить запись" }).click();
  await form.getByLabel("Дата").fill("2026-12-28");
  await form.getByLabel("Время", { exact: true }).fill("12:00");
  await form.getByLabel("Таблетки — название").fill("Тестовая запись");
  await form.getByRole("button", { name: "Добавить запись" }).click();
  await page.getByRole("button", { name: "Всё время" }).click();
  await expect(page.getByText("Температура: 36.8 °C")).toBeVisible();
  await expect(page.getByText("Таблетки: Тестовая запись")).toBeVisible();
  await page.reload();
  await page.getByRole("button", { name: "Отслеживаю сейчас" }).click();
  await page.getByRole("button", { name: "Всё время" }).click();
  await expect(page.getByText("Таблетки: Тестовая запись")).toBeVisible();
  await page.getByLabel("Время с", { exact: true }).fill("10:00");
  await expect(page.getByText("Температура: 36.8 °C")).toHaveCount(0);
  const entry = page.locator("article").filter({ hasText: "Тестовая запись" });
  await entry.getByRole("button", { name: "Изменить" }).click();
  await form.getByLabel("Доза (необязательно)").fill("1 таблетка");
  await form.getByRole("button", { name: "Сохранить изменения" }).click();
  await expect(entry).toContainText("1 таблетка");
  page.once("dialog", dialog => dialog.accept());
  await entry.getByRole("button", { name: "Удалить" }).click();
  await expect(entry).toHaveCount(0);
});

test("settings exposes MCP link to signed-in user", async ({ page }) => {
  await page.route("**/api/auth/me", route => route.fulfill({ json: { user: { id: "test-user", email: "test@example.invalid" } } }));
  await page.route("**/api/mcp/connections", route => route.fulfill({ json: { url: "https://example.invalid/api/mcp", connections: [] } }));
  await page.goto("/");
  await page.getByRole("button", { name: "Настройки", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Настройки" })).toBeVisible();
  await expect(page.getByLabel("URL MCP")).toHaveValue("https://example.invalid/api/mcp");
  await expect(page.getByRole("button", { name: "Копировать URL" })).toBeVisible();
});
