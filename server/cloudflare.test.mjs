import { test } from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { readFileSync } from "node:fs";
import { D1Database } from "./cloudflare/d1-database.mjs";
import { encryptPayload, decryptPayload } from "./security.mjs";
import { fetchHandler } from "./cloudflare/worker.mjs";
import { randomUUID } from "node:crypto";

function localD1() {
  const db = new DatabaseSync(":memory:");
  db.exec("PRAGMA foreign_keys=ON");
  db.exec(readFileSync(new URL("./cloudflare/migrations/0001_initial.sql", import.meta.url), "utf8"));
  db.exec(readFileSync(new URL("./cloudflare/migrations/0002_user_age.sql", import.meta.url), "utf8"));
  const statement = (sql, args = []) => {
    const prepared = () => db.prepare(sql);
    const params = args.map(value => value instanceof ArrayBuffer ? new Uint8Array(value) : value);
    return {
      bind: (...next) => statement(sql, next),
      first: async () => prepared().get(...params),
      all: async () => ({ results: prepared().all(...params) }),
      run: async () => ({ meta: { changes: Number(prepared().run(...params).changes) } }),
      batchResult: () => /^SELECT/i.test(sql) ? { results: prepared().all(...params) } :
        { meta: { changes: Number(prepared().run(...params).changes) } },
    };
  };
  const binding = { prepare: statement, batch: async statements => {
    db.exec("BEGIN");
    try { const result = statements.map(s => s.batchResult()); db.exec("COMMIT"); return result; }
    catch (error) { db.exec("ROLLBACK"); throw error; }
  } };
  return { db, binding };
}
test("D1 adapter preserves encrypted chunks, CAS revisions and operation idempotency", async t => {
  const { db, binding } = localD1(); t.after(() => db.close());
  const database = new D1Database(binding);
  assert.equal(await database.healthCheck(), true);
  const userId = randomUUID(), key = Buffer.alloc(32, 1), now = new Date().toISOString();
  await database.createUser({ id: userId, email: "test@example.invalid", salt: Buffer.alloc(16), passwordHash: Buffer.alloc(64), createdAt: now });
  const snapshot = { bytes: "x".repeat(2 * 1024 * 1024) };
  const operation = randomUUID();
  const first = await database.saveBackup(userId, encryptPayload(snapshot,key), null, now, operation, "hash1", 1, ["currentTracking"]);
  assert.equal(first.revision, 1);
  assert.equal(db.prepare("SELECT count(*) AS n FROM backup_chunks").get().n, 3);
  assert.equal(decryptPayload(await database.getBackup(userId),key).bytes.length, snapshot.bytes.length);
  assert.equal((await database.saveBackup(userId, encryptPayload({},key), null, now, operation, "hash1", 1)).duplicate, true);
  assert.equal((await database.saveBackup(userId, encryptPayload({},key), null, now, operation, "hash2", 1)).reason, "operation-id-reused");
  assert.equal((await database.saveBackup(userId, encryptPayload({},key), null, now, randomUUID(), "hash2", 1)).conflict, true);
  const next = await database.saveBackup(userId, encryptPayload({ new: true },key), 1, now, randomUUID(), "hash2", 1);
  assert.equal(next.revision, 2);
  assert.deepEqual(decryptPayload(await database.getBackup(userId),key), { new: true });
  assert.equal(db.prepare("SELECT count(*) AS n FROM backup_chunks").get().n, 1);
  assert.equal((await database.listChanges(userId)).length, 2);
  assert.equal(await database.rateLimited("key", 1, 60000), false);
  assert.equal(await database.rateLimited("key", 1, 60000), true);
});
test("Worker Fetch adapter checks readiness, origin and authentication", async t => {
  const { db, binding } = localD1(); t.after(() => db.close());
  const origin = "https://worker.example";
  const env = { HEALTH_DB: binding, DATA_ENCRYPTION_KEY: "01".repeat(32), MCP_PUBLIC_ORIGIN: origin, FRONTEND_ORIGIN: "https://frontend.example" };
  const call = (path, init) => fetchHandler(new Request(origin + path, init), env);
  assert.equal((await call("/api/ready")).status, 200);
  assert.equal((await call("/api/mcp", { method: "POST" })).status, 401);
  assert.equal((await call("/api/auth/register", { method: "POST", headers: { Origin: "https://other.example" } })).status, 403);
  assert.equal((await call("/api/data")).status, 401);
  const response = await call("/api/auth/register", { method: "POST", headers: { Origin: env.FRONTEND_ORIGIN, "Content-Type": "application/json" }, body: JSON.stringify({ email: "worker@example.invalid", password: "test-password-123", age: 34 }) });
  assert.equal(response.status, 201);
  assert.match(response.headers.get("set-cookie"), /__Host-life_maps_session=.*Secure/);
  const cookie = response.headers.get("set-cookie").split(";")[0];
  assert.equal((await call("/api/auth/me", { headers: { Cookie: cookie } })).status, 200);
  const connections = await (await call("/api/mcp/connections", { headers: { Cookie: cookie } })).json();
  assert.equal(connections.url, origin + "/mcp");
  assert.equal(connections.frontendUrl, env.FRONTEND_ORIGIN + "/");
  assert.equal(connections.fallbackUrl, env.FRONTEND_ORIGIN + "/mcp");
  for (const [path, suffix] of [["/mcp/frontend", "/mcp"], ["/mcp/frontend-root", "/"]]) {
    const challenge = await call(path, { method: "POST", headers: { Origin: "https://chatgpt.com" } });
    assert.equal(challenge.status, 401);
    const metadataPath = "/.well-known/oauth-protected-resource" + path;
    const metadata = await (await call(metadataPath)).json();
    assert.equal(metadata.resource, env.FRONTEND_ORIGIN + suffix);
    assert.deepEqual(metadata.authorization_servers, [origin]);
    assert.equal(challenge.headers.get("www-authenticate"), 'Bearer resource_metadata="' + env.FRONTEND_ORIGIN +
      "/.well-known/oauth-protected-resource" + (suffix === "/" ? "" : suffix) + '"');
  }
  assert.equal((await call("/api/auth/logout", { method: "POST", headers: { Cookie: cookie, Origin: env.FRONTEND_ORIGIN } })).status, 200);
  assert.equal((await (await call("/api/auth/me", { headers: { Cookie: cookie } })).json()).user, null);
  const login = (password) => call("/api/auth/login", { method: "POST", headers: { Origin: env.FRONTEND_ORIGIN, "Content-Type": "application/json" }, body: JSON.stringify({ email: "worker@example.invalid", password }) });
  assert.equal((await login("wrong-password")).status, 401);
  const signedIn = await login("test-password-123");
  assert.equal(signedIn.status, 200);
  assert.match(signedIn.headers.get("set-cookie"), /__Host-life_maps_session=.*Secure/);
});
