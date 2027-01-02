import { test } from "node:test";
import assert from "node:assert/strict";
import { createAppServer } from "./app.mjs";

test("account registration requires age and existing profiles can complete or update it", async t => {
  const server = createAppServer({ databasePath: ":memory:", encryptionKey: Buffer.alloc(32, 9), secureCookies: false, mcpPublicOrigin: "" });
  await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
  t.after(() => new Promise(resolve => server.close(resolve)));
  const base = `http://127.0.0.1:${server.address().port}`;
  const send = (path, body, cookie) => fetch(base + path, {
    method: path === "/api/auth/profile" ? "PATCH" : "POST",
    headers: { "Content-Type": "application/json", ...(cookie ? { Cookie: cookie } : {}) },
    body: JSON.stringify(body),
  });

  const missingAge = await send("/api/auth/register", { email: "missing-age@example.test", password: "long-password-123" });
  assert.equal(missingAge.status, 400);

  const registration = await send("/api/auth/register", { email: "age@example.test", password: "long-password-123", age: 37 });
  assert.equal(registration.status, 201);
  assert.equal((await registration.clone().json()).user.age, 37);
  const cookie = registration.headers.get("set-cookie").split(";")[0];
  assert.equal((await (await fetch(base + "/api/auth/me", { headers: { Cookie: cookie } })).json()).user.age, 37);

  const update = await send("/api/auth/profile", { age: 38 }, cookie);
  assert.equal(update.status, 200);
  assert.equal((await update.json()).user.age, 38);
  assert.equal((await (await fetch(base + "/api/auth/me", { headers: { Cookie: cookie } })).json()).user.age, 38);
  assert.equal((await send("/api/auth/profile", { age: 121 }, cookie)).status, 400);
});
