import { expect, test } from "@playwright/test";
import { createHash, randomUUID } from "node:crypto";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";

test("external browser OAuth navigation, consent submission and callback complete with real Origin headers", async ({ page, request }) => {
  const origin = "http://127.0.0.1:4173";
  let authorization = "", callbackReferrer: string | undefined;
  const clientServer = createServer((req, res) => {
    res.setHeader("Content-Type", "text/html");
    if (req.url?.startsWith("/callback?")) {
      callbackReferrer = req.headers.referer;
      res.end("<h1>Connected</h1>");
    } else res.end(`<a href="${authorization.replaceAll("&", "&amp;")}">Connect</a>`);
  });
  await new Promise<void>(resolve => clientServer.listen(0, "127.0.0.1", resolve));
  const clientOrigin = `http://127.0.0.1:${(clientServer.address() as AddressInfo).port}`;
  const callback = clientOrigin + "/callback";
  try {
    const email = `oauth-browser-${randomUUID()}@example.test`, password = "oauth-browser-password";
    const account = await request.post("/api/auth/register", { data: { email, password } });
    expect(account.status()).toBe(201);
    const registration = await request.post("/oauth/register", { data: { client_name: "Browser OAuth test", redirect_uris: [callback] } });
    expect(registration.status()).toBe(201);
    const { client_id } = await registration.json();
    const verifier = "c".repeat(64), state = randomUUID();
    const params = new URLSearchParams({ client_id, redirect_uri: callback, response_type: "code",
      code_challenge_method: "S256", code_challenge: createHash("sha256").update(verifier).digest("base64url"), state,
      scope: "health:read health:write offline_access", resource: origin + "/mcp" });
    authorization = origin + "/authorize?" + params;
    await page.goto(clientOrigin + "/start");
    await page.getByText("Connect", { exact: true }).click();
    await expect(page.getByRole("heading", { name: "Подключить ИИ к Life Maps" })).toBeVisible();
    await page.getByLabel("Электронная почта").fill(email);
    await page.getByLabel("Пароль").fill("incorrect-password");
    await page.getByRole("checkbox").check();
    await page.getByRole("button", { name: "Разрешить доступ" }).click();
    await expect(page.getByRole("alert")).toContainText("Неверная электронная почта или пароль");
    await page.getByLabel("Электронная почта").fill(email);
    await page.getByLabel("Пароль").fill(password);
    await page.getByRole("checkbox").check();
    const submitted = page.waitForResponse(response => response.url() === origin + "/authorize" && response.request().method() === "POST");
    await page.getByRole("button", { name: "Разрешить доступ" }).click();
    const response = await submitted;
    expect(await response.request().headerValue("origin")).toBe(origin);
    expect(response.status()).toBe(303);
    await expect(page.getByRole("heading", { name: "Connected" })).toBeVisible();
    expect(callbackReferrer).toBeUndefined();
    const location = new URL(page.url());
    expect(location.searchParams.get("state")).toBe(state);
    const exchange = await request.post("/oauth/token", { form: { grant_type: "authorization_code", code: location.searchParams.get("code")!,
      client_id, redirect_uri: callback, code_verifier: verifier, resource: origin + "/mcp" } });
    expect(exchange.status()).toBe(200);
    const { access_token } = await exchange.json();
    const tools = await request.post("/mcp", { headers: { Authorization: "Bearer " + access_token },
      data: { jsonrpc: "2.0", id: 1, method: "tools/list" } });
    expect(tools.status()).toBe(200);
    expect((await tools.json()).result.tools.length).toBeGreaterThan(0);
  } finally { await new Promise<void>(resolve => clientServer.close(() => resolve())); }
});
