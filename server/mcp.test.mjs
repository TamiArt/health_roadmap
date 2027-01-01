import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash, randomUUID } from "node:crypto";
import { createAppServer } from "./app.mjs";

test("remote MCP OAuth, account isolation, bidirectional data, idempotency and revocation", async t => {
  const publicOrigin = "https://health.example";
  const server = createAppServer({ databasePath: ":memory:", encryptionKey: Buffer.alloc(32, 7), secureCookies: false, mcpPublicOrigin: publicOrigin });
  await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
  t.after(() => new Promise(resolve => server.close(resolve)));
  const base = `http://127.0.0.1:${server.address().port}`;
  const request = (path, options) => fetch(base + path, options);
  const send = (path, data, headers = {}, method = "POST") => request(path, { method, headers: { "Content-Type": "application/json", ...headers }, body: JSON.stringify(data) });
  const form = (path, data, headers = {}) => request(path, { method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded", ...headers }, body: new URLSearchParams(data), redirect: "manual" });
  const register = async email => {
    const res = await send("/api/auth/register", { email, password: "long-password-123" });
    assert.equal(res.status, 201);
    return res.headers.get("set-cookie").split(";")[0];
  };
  const alice = await register("alice@example.test"), bob = await register("bob@example.test");
  const put = async (cookie, records) => {
    const response = await send("/api/data", { payload: { format: "life-maps-backup", schemaVersion: 1, records }, expectedRevision: null, operationId: randomUUID() }, { Cookie: cookie }, "PUT");
    assert.equal(response.status, 200);
  };
  await put(alice, { children: [{ id: "child-a", name: "Child A", birthYear: 2020, emoji: "★" }],
    preventiveChecklist: { "age20-cytology": true },
    healthEvents: [{ id: "existing", title: "Existing", date: "2026-12-01", description: "", kind: "other" }] });
  await put(bob, { healthEvents: [{ id: "private", title: "Other account", date: "2026-12-01", description: "", kind: "other" }] });
  assert.equal((await send("/api/mcp", {}, { Origin: "https://foreign.example" })).status, 403);
  assert.equal((await send("/api/mcp", {}, { Origin: "null" })).status, 403);
  const unauthorized = await send("/api/mcp", {});
  assert.equal(unauthorized.status, 401);
  assert.match(unauthorized.headers.get("www-authenticate"), /oauth-protected-resource/);
  const resource = await (await request("/.well-known/oauth-protected-resource/api/mcp")).json();
  assert.equal(resource.resource, publicOrigin + "/api/mcp");
  const canonicalResource = await (await request("/.well-known/oauth-protected-resource/mcp")).json();
  assert.equal(canonicalResource.resource, publicOrigin + "/mcp");
  const canonicalChallenge = await send("/mcp", {});
  assert.equal(canonicalChallenge.status, 401);
  assert.match(canonicalChallenge.headers.get("www-authenticate"), /oauth-protected-resource\/mcp"/);
  assert.equal((await send("/mcp", {}, { Origin: "https://foreign.example" })).status, 403);
  for (const origin of ["https://chatgpt.com", "https://chat.openai.com"]) {
    const preflight = await request("/mcp", { method: "OPTIONS", headers: { Origin: origin,
      "Access-Control-Request-Method": "POST", "Access-Control-Request-Headers": "authorization, content-type, mcp-protocol-version" } });
    assert.equal(preflight.status, 204);
    assert.equal(preflight.headers.get("access-control-allow-origin"), origin);
    assert.equal(preflight.headers.get("access-control-allow-credentials"), null);
    const challenge = await send("/mcp", {}, { Origin: origin });
    assert.equal(challenge.status, 401);
    assert.equal(challenge.headers.get("access-control-allow-origin"), origin);
    assert.match(challenge.headers.get("access-control-expose-headers"), /WWW-Authenticate/);
  }
  assert.equal((await request("/mcp", { method: "OPTIONS", headers: { Origin: "https://chatgpt.com.evil.example",
    "Access-Control-Request-Method": "POST" } })).status, 403);
  assert.equal((await request("/mcp", { method: "OPTIONS", headers: { Origin: "https://chatgpt.com",
    "Access-Control-Request-Method": "POST", "Access-Control-Request-Headers": "x-forbidden" } })).status, 403);
  const metadata = await (await request("/.well-known/oauth-authorization-server")).json();
  assert.equal(metadata.issuer, publicOrigin);
  assert.equal(metadata.authorization_endpoint, publicOrigin + "/authorize");
  assert.equal(metadata.registration_endpoint, publicOrigin + "/oauth/register");
  assert.equal(metadata.token_endpoint, publicOrigin + "/oauth/token");
  assert.ok(metadata.scopes_supported.includes("offline_access"));
  const redirect = "https://client.example/callback";
  const registration = await send("/api/mcp/oauth/register", { client_name: "Test AI", redirect_uris: [redirect], token_endpoint_auth_method: "none" });
  assert.equal(registration.status, 201);
  const client = await registration.json();
  const verifier = "a".repeat(64);
  const challenge = createHash("sha256").update(verifier).digest("base64url");
  async function authorize(scope) {
    const params = { client_id: client.client_id, redirect_uri: redirect, response_type: "code", code_challenge: challenge,
      code_challenge_method: "S256", state: "test-state", resource: resource.resource, scope };
    const page = await request("/api/mcp/oauth/authorize?" + new URLSearchParams(params), { headers: { Origin: "https://client.example" } });
    assert.equal(page.status, 200);
    assert.equal(page.headers.get("cache-control"), "no-store");
    assert.equal(page.headers.get("referrer-policy"), "same-origin");
    assert.match(page.headers.get("content-security-policy"), /form-action 'self' https:\/\/client\.example;/);
    const nonce = /name="nonce" value="([^"]+)"/.exec(await page.text())[1];
    const cookie = page.headers.get("set-cookie").split(";")[0];
    const input = { nonce, request: JSON.stringify(params), email: "alice@example.test", password: "long-password-123", consent: "yes" };
    assert.equal((await form("/api/mcp/oauth/authorize", input, { Origin: "https://foreign.example" })).status, 403);
    assert.equal((await form("/api/mcp/oauth/authorize", input, { Origin: "https://chatgpt.com" })).status, 403);
    assert.equal((await form("/api/mcp/oauth/authorize", input, { Origin: "null" })).status, 403);
    assert.equal((await form("/api/mcp/oauth/authorize", input)).status, 403);
    assert.equal((await form("/api/mcp/oauth/authorize", input, { Origin: publicOrigin })).status, 403);
    const incorrect = await form("/api/mcp/oauth/authorize", { ...input, password: "wrong-password" }, { Origin: publicOrigin, Cookie: cookie });
    assert.equal(incorrect.status, 200);
    const retryHtml = await incorrect.text();
    assert.match(retryHtml, /Неверная электронная почта или пароль/);
    const retryNonce = /name="nonce" value="([^"]+)"/.exec(retryHtml)[1];
    assert.notEqual(retryNonce, nonce);
    assert.equal((await form("/api/mcp/oauth/authorize", input, { Origin: publicOrigin, Cookie: cookie })).status, 403);
    const retryCookie = incorrect.headers.get("set-cookie").split(";")[0];
    const response = await form("/api/mcp/oauth/authorize", { ...input, nonce: retryNonce }, { Origin: "null", "Sec-Fetch-Site": "same-origin", Cookie: retryCookie });
    assert.equal(response.status, 303);
    assert.equal(response.headers.get("referrer-policy"), "no-referrer");
    const location = new URL(response.headers.get("location"));
    assert.equal(location.searchParams.get("state"), "test-state");
    const code = location.searchParams.get("code");
    const tokenInput = { grant_type: "authorization_code", code, client_id: client.client_id, redirect_uri: redirect, code_verifier: verifier };
    assert.equal((await form("/api/mcp/oauth/token", { ...tokenInput, code_verifier: "b".repeat(64) })).status, 400);
    const tokenResponse = await form("/api/mcp/oauth/token", tokenInput);
    assert.equal(tokenResponse.status, 200);
    assert.equal((await form("/api/mcp/oauth/token", tokenInput)).status, 400);
    return tokenResponse.json();
  }
  let tokens = await authorize("health:read health:write");
  let id = 0;
  const rpc = async (method, params, token = tokens.access_token) => {
    const response = await send("/api/mcp", { jsonrpc: "2.0", id: ++id, method, params }, { Authorization: "Bearer " + token });
    assert.equal(response.status, 200);
    return (await response.json()).result;
  };
  const call = async (name, args, token) => {
    const response = await rpc("tools/call", { name, arguments: args }, token);
    return response.isError ? response : JSON.parse(response.content[0].text);
  };
  assert.equal((await rpc("initialize", { protocolVersion: "2025-06-18" })).protocolVersion, "2025-06-18");
  assert.equal((await rpc("tools/list", {})).tools.length, 7);
  const browserTools = await send("/mcp", { jsonrpc: "2.0", id: 99, method: "tools/list" }, { Origin: "https://chatgpt.com", Authorization: "Bearer " + tokens.access_token });
  assert.equal(browserTools.status, 200);
  assert.equal(browserTools.headers.get("access-control-allow-origin"), "https://chatgpt.com");
  assert.equal((await browserTools.json()).result.tools.length, 7);
  assert.deepEqual((await call("list_profiles", {})).profiles.map(p => p.id), ["adult", "child-a"]);
  assert.deepEqual((await call("list_health_records", { profile: "adult", collection: "healthEvents" })).records.map(r => r.id), ["existing"]);
  assert.equal((await call("list_health_records", { profile: "other-child", collection: "healthEvents" })).isError, true);
  const args = { profile: "adult", operationId: randomUUID(), date: "2026-12-28", testName: "Ferritin", notes: "User report",
    indicators: [{ name: "Ferritin", value: 36.9, unit: "ng/ml" }], documents: [{ name: "report.pdf", mimeType: "application/pdf", base64: Buffer.from("%PDF-1.4").toString("base64") }] };
  const saved = await call("append_lab_result", args);
  assert.equal(saved.revision, 2);
  assert.equal((await call("append_lab_result", args)).duplicate, true);
  assert.equal((await call("append_lab_result", { ...args, notes: "Changed" })).isError, true);
  assert.equal((await call("append_lab_result", { ...args, operationId: randomUUID(), date: "2026-02-30" })).isError, true);
  const ultrasound = await call("append_ultrasound", { profile: "child-a", operationId: randomUUID(), date: "2026-12-28", type: "Ultrasound", doctorSurname: "Test", result: "Confirmed report" });
  assert.equal(ultrasound.revision, 3);
  const account = await (await request("/api/data", { headers: { Cookie: alice } })).json();
  assert.equal(account.payload.records.preventiveChecklist["age20-cytology"], true);
  assert.equal(account.payload.records.labResultEntries[0].indicators[0].value, 36.9);
  assert.equal(account.payload.records["childHealth:child-a:ultrasoundRecords"][0].result, "Confirmed report");
  assert.ok(account.payload.records.labResultEntries[0].documents[0].blob.base64);
  const mcpRead = await call("list_health_records", { profile: "adult", collection: "labResultEntries" });
  assert.equal(mcpRead.records[0].documents[0].blob.bytesOmitted, true);
  assert.equal(mcpRead.records[0].documents[0].blob.base64, undefined);
  const document = await call("read_health_document", { profile: "adult", collection: "labResultEntries", documentId: mcpRead.records[0].documents[0].id });
  assert.equal(Buffer.from(document.base64, "base64").toString(), "%PDF-1.4");
  assert.equal((await call("read_health_document", { profile: "child-a", collection: "labResultEntries", documentId: mcpRead.records[0].documents[0].id })).isError, true);
  assert.equal((await (await request("/api/data", { headers: { Cookie: bob } })).json()).revision, 1);
  const webWrite = await send("/api/data", { payload: { ...account.payload, records: { ...account.payload.records, healthEvents: [...account.payload.records.healthEvents, { id: "from-app", date: "2026-12-28", title: "From app", description: "", kind: "other" }] } }, expectedRevision: 3, operationId: randomUUID() }, { Cookie: alice }, "PUT");
  assert.equal(webWrite.status, 200);
  assert.ok((await call("list_health_records", { profile: "adult", collection: "healthEvents" })).records.some(r => r.id === "from-app"));
  const trackArgs = { profile: "adult", operationId: randomUUID(), date: "2026-12-29", time: "08:15", medication: { name: "Test medicine" } };
  const tracked = await call("append_current_tracking", trackArgs);
  assert.equal(tracked.revision, 5);
  assert.equal((await call("append_current_tracking", trackArgs)).duplicate, true);
  assert.equal((await call("append_current_tracking", { profile: "adult", operationId: randomUUID(), date: "2026-12-29", time: "08:15" })).isError, true);
  const trackAccount = await (await request("/api/data", { headers: { Cookie: alice } })).json();
  assert.equal(trackAccount.payload.records.currentTracking[0].medication.name, "Test medicine");
  assert.equal((await call("list_health_records", { profile: "adult", collection: "currentTracking" })).records.length, 1);
  const trackWeb = await send("/api/data", { payload: { ...trackAccount.payload, records: { ...trackAccount.payload.records, currentTracking: [...trackAccount.payload.records.currentTracking, { id: "web-track", date: "2026-12-29", time: "08:30", temperature: 36.6 }] } }, expectedRevision: 5, operationId: randomUUID() }, { Cookie: alice }, "PUT");
  assert.equal(trackWeb.status, 200);
  assert.equal((await call("list_health_records", { profile: "adult", collection: "currentTracking" })).records[1].temperature, 36.6);
  const readonly = await authorize("health:read");
  assert.equal((await rpc("tools/list", {}, readonly.access_token)).tools.length, 3);
  assert.equal((await call("append_lab_result", { ...args, operationId: randomUUID() }, readonly.access_token)).isError, true);
  const prior = tokens;
  const refreshInput = { grant_type: "refresh_token", refresh_token: tokens.refresh_token, client_id: client.client_id };
  const refreshed = await form("/api/mcp/oauth/token", refreshInput);
  assert.equal(refreshed.status, 200);
  tokens = await refreshed.json();
  assert.equal((await form("/api/mcp/oauth/token", refreshInput)).status, 400);
  assert.equal((await send("/api/mcp", {}, { Authorization: "Bearer " + prior.access_token })).status, 401);
  const connections = await (await request("/api/mcp/connections", { headers: { Cookie: alice } })).json();
  const connection = connections.connections.find(c => c.scope.includes("health:write"));
  assert.ok(connection);
  await request("/api/mcp/connections?id=" + connection.id, { method: "DELETE", headers: { Cookie: bob } });
  assert.equal((await rpc("ping", {})) instanceof Object, true);
  await request("/api/mcp/connections?id=" + connection.id, { method: "DELETE", headers: { Cookie: alice } });
  assert.equal((await send("/api/mcp", {}, { Authorization: "Bearer " + tokens.access_token })).status, 401);
  assert.equal((await form("/api/mcp/oauth/token", { ...refreshInput, refresh_token: tokens.refresh_token })).status, 400);
});

test("MCP disabled by default", async t => {
  const server = createAppServer({ databasePath: ":memory:", encryptionKey: Buffer.alloc(32), secureCookies: false, mcpPublicOrigin: "" });
  await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
  t.after(() => new Promise(resolve => server.close(resolve)));
  assert.equal((await fetch(`http://127.0.0.1:${server.address().port}/api/mcp`)).status, 404);
});
