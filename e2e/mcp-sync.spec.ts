import { openAccountPanel } from "./local-workspace";
import { expect, test } from "@playwright/test";
import { createHash, randomUUID } from "node:crypto";

test("MCP OAuth writes appear in the application and app changes are readable via MCP", async ({ page, request }) => {
  test.setTimeout(60_000);
  const origin = "http://127.0.0.1:4173";
  const email = `mcp-${randomUUID()}@example.test`;
  const password = "test-password-for-mcp";
  await page.goto("/");
  await page.getByRole("button", { name: "Регистрация", exact: true }).click();
  await page.getByLabel("Электронная почта").fill(email);
  await page.locator('input[type="password"]').fill(password);
  await page.getByRole("button", { name: "Создать аккаунт" }).click();
  await openAccountPanel(page);
  await expect(page.getByText("Синхронизировано", { exact: true })).toBeVisible({ timeout: 20_000 });
  await page.getByRole("button", { name: "Подключение ИИ (MCP)" }).click();
  await expect(page.getByLabel("URL MCP")).toHaveValue(origin + "/mcp");
  const redirect = "https://client.example/callback";
  const registration = await request.post("/oauth/register", { data: { client_name: "E2E MCP", redirect_uris: [redirect] } });
  expect(registration.status()).toBe(201);
  const { client_id } = await registration.json();
  const verifier = "e".repeat(64);
  const params = { client_id, redirect_uri: redirect, response_type: "code", code_challenge_method: "S256",
    code_challenge: createHash("sha256").update(verifier).digest("base64url"), state: randomUUID(), scope: "health:read health:write" };
  const consent = await request.get("/authorize?" + new URLSearchParams(params));
  const nonce = /name="nonce" value="([^"]+)"/.exec(await consent.text())![1];
  const authorized = await request.post("/authorize", { form: { nonce, request: JSON.stringify(params), email, password, consent: "yes" },
    headers: { Origin: origin }, maxRedirects: 0 });
  expect(authorized.status()).toBe(303);
  const code = new URL(authorized.headers().location).searchParams.get("code")!;
  const exchange = await request.post("/oauth/token", { form: { grant_type: "authorization_code", client_id, redirect_uri: redirect, code, code_verifier: verifier } });
  expect(exchange.status()).toBe(200);
  const { access_token } = await exchange.json();
  async function call(name: string, args: object) {
    const response = await request.post("/mcp", { headers: { Authorization: "Bearer " + access_token },
      data: { jsonrpc: "2.0", id: randomUUID(), method: "tools/call", params: { name, arguments: args } } });
    expect(response.status()).toBe(200);
    const result = (await response.json()).result;
    expect(result.isError).toBeFalsy();
    return JSON.parse(result.content[0].text);
  }
  await page.getByRole("button", { name: "Подключение ИИ (MCP)" }).click();
  await page.getByRole("button", { name: "Аккаунт и синхронизация" }).click();
  await page.getByRole("button", { name: "Здоровье", exact: true }).click();
  await page.getByRole("tab", { name: "События", exact: true }).click();
  await call("append_health_event", { profile: "adult", operationId: randomUUID(), date: "2026-12-28", kind: "other",
    title: "Запись из MCP", description: "Тестовые данные", facility: "" });
  await expect(page.getByRole("heading", { name: "Запись из MCP", exact: true })).toBeVisible({ timeout: 20_000 });
  await page.getByRole("button", { name: "Добавить", exact: true }).click();
  await page.getByLabel("Дата").fill("2026-12-28");
  await page.getByLabel("Тип события").selectOption("other");
  await page.getByLabel("Название события").fill("Запись из приложения");
  await page.getByRole("button", { name: "Сохранить", exact: true }).click();
  await expect.poll(async () => (await call("list_health_records", { profile: "adult", collection: "healthEvents" })).records.map((row: { title: string }) => row.title), { timeout: 20_000 }).toContain("Запись из приложения");
  await page.getByRole("button", { name: "Отслеживаю сейчас" }).click();
  await call("append_current_tracking", { profile: "adult", operationId: randomUUID(), date: "2026-12-28", time: "09:00", temperature: 36.7 });
  await page.getByRole("button", { name: "Всё время" }).click();
  await expect(page.getByText("Температура: 36.7 °C")).toBeVisible({ timeout: 20_000 });
  const form = page.locator("#tracking-form");
  await form.getByLabel("Дата").fill("2026-12-28");
  await form.getByLabel("Время", { exact: true }).fill("10:00");
  await form.getByLabel("Сахар", { exact: true }).fill("5,4");
  await form.getByRole("button", { name: "Добавить запись" }).click();
  await expect.poll(async () => (await call("list_health_records", { profile: "adult", collection: "currentTracking" })).records.some((row: { glucose?: { value: number } }) => row.glucose?.value === 5.4), { timeout: 20_000 }).toBe(true);

  // The same report must appear in the standard catalogue without a second
  // stored measurement or a manual refresh, even while the app is open.
  await page.getByRole("button", { name: "Здоровье", exact: true }).click();
  await page.getByRole("tab", { name: "Анализы", exact: true }).click();
  const catalog = page.getByRole("tabpanel", { name: "Анализы", exact: true });
  await catalog.getByRole("searchbox").fill("амг");
  await catalog.getByRole("button", { name: /Репродуктивное здоровье/ }).click();
  const card = catalog.getByTestId("lab-test-r6");
  const operationId = randomUUID();
  const report = { profile: "adult", operationId, date: "2026-12-28", testName: "Тестовая панель", notes: "",
    indicators: [{ name: "AMH", value: 1.23, unit: "нг/мл" }] };
  await call("append_lab_result", report);
  await expect(card.getByText("1.23 нг/мл", { exact: true })).toBeVisible({ timeout: 20_000 });
  await expect(card.getByText("28.12.2026", { exact: true })).toBeVisible();
  await call("append_lab_result", report);
  await expect(card.getByText("1.23 нг/мл", { exact: true })).toHaveCount(1);
  await card.getByRole("button", { name: "Из истории анализов" }).click();
  await expect(page.getByRole("tab", { name: "История", exact: true })).toHaveAttribute("aria-selected", "true");
  await expect(page.getByRole("heading", { name: "Тестовая панель", exact: true })).toBeVisible();

});
