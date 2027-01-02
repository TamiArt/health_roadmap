import { randomUUID } from "node:crypto";
import { backupValidationError } from "./backup-validation.mjs";
import { createSessionToken, hashPassword, hashSessionToken, isValidEmail, normalizeEmail, verifyPassword } from "./security.mjs";
import { loadAccountData, saveAccountData, isOperationId } from "./account-data.mjs";
import { createMcpRoutes } from "./mcp/routes.mjs";
const SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000;
const MAX_BODY_BYTES = 105 * 1024 * 1024;
function sendJson(response, status, payload, headers = {}) {
  response.writeHead(status, { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store", ...headers });
  response.end(JSON.stringify(payload));
}

function parseCookies(header = "") {
  return Object.fromEntries(header.split(";").map(part => part.trim()).filter(Boolean).map(part => {
    const separator = part.indexOf("=");
    return separator < 0 ? [part, ""] : [part.slice(0, separator), decodeURIComponent(part.slice(separator + 1))];
  }));
}

async function readJson(request) {
  const chunks = [];
  let size = 0;
  for await (const chunk of request) {
    size += chunk.length;
    if (size > MAX_BODY_BYTES) {
      const error = new Error("Размер запроса превышает допустимые 105 МБ.");
      error.status = 413;
      throw error;
    }
    chunks.push(chunk);
  }
  try {
    return JSON.parse(Buffer.concat(chunks).toString("utf8"));
  } catch {
    const error = new Error("Некорректный JSON в запросе.");
    error.status = 400;
    throw error;
  }
}


function createRateLimiter() {
  const attempts = new Map();
  let nextCleanup = 0;
  return (key, limit, windowMs) => {
    const now = Date.now();
    if (now >= nextCleanup) {
      for (const [entry, attempt] of attempts) if (attempt.resetAt <= now) attempts.delete(entry);
      nextCleanup = now + 60000;
    }
    if (!attempts.has(key) && attempts.size >= 10000) return true;
    const current = attempts.get(key);
    if (!current || current.resetAt <= now) {
      attempts.set(key, { count: 1, resetAt: now + windowMs });
      return false;
    }
    current.count += 1;
    return current.count > limit;
  };
}

function cookieName(secure) {
  return secure ? "__Host-life_maps_session" : "life_maps_session";
}

function sessionCookie(token, secure) {
  return `${cookieName(secure)}=${encodeURIComponent(token)}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${SESSION_TTL_MS / 1000}${secure ? "; Secure" : ""}`;
}

function clearSessionCookie(secure) {
  return `${cookieName(secure)}=; Path=/; HttpOnly; SameSite=Strict; Max-Age=0${secure ? "; Secure" : ""}`;
}

export function createRequestHandler({ database, encryptionKey, secureCookies, mcpPublicOrigin, mcpStore, registrationRateLimit = 5, frontendOrigin, serveStatic, rateLimited = createRateLimiter() }) {
  const mcp = createMcpRoutes({ database, encryptionKey, publicOrigin: mcpPublicOrigin, frontendOrigin, rateLimited, store: mcpStore });

  return async (request, response) => {
    const requestId = randomUUID();
    request.requestId = requestId;
    const requestStartedAt = performance.now();
    response.setHeader("X-Request-Id", requestId);
    response.on("finish", () => {
      console.log(JSON.stringify({
        timestamp: new Date().toISOString(), level: response.statusCode >= 500 ? "error" : "info",
        event: "http_request", requestId, method: request.method ?? "GET",
        path: new URL(request.url ?? "/", "http://localhost").pathname,
        status: response.statusCode, durationMs: Math.round(performance.now() - requestStartedAt),
      }));
    });
    const url = new URL(request.url ?? "/", "http://localhost");
    const method = request.method ?? "GET";
    const ip = request.socket.remoteAddress ?? "unknown";
    const authRoute = url.pathname.startsWith("/api/auth/");
    try {
      if (await mcp.publicRoute(request, response, url)) return;
      if (method !== "GET" && method !== "HEAD" && url.pathname.startsWith("/api/")) {
        const origin = request.headers.origin;
        if (origin) {
          let originHost = "";
          try { originHost = new URL(origin).host; } catch { /* malformed Origin is rejected below */ }
          if (!originHost || originHost !== request.headers.host && origin !== frontendOrigin) {
            sendJson(response, 403, { error: "Запрос с другого источника запрещён." });
            return;
          }
        }
      }

      if (method === "GET" && url.pathname === "/api/health") {
        sendJson(response, 200, { status: "ok", timestamp: new Date().toISOString() });
        return;
      }

      if (method === "GET" && url.pathname === "/api/ready") {
        const databaseReady = await database.healthCheck();
        const encryptionReady = Buffer.isBuffer(encryptionKey) && encryptionKey.length === 32;
        const ready = databaseReady && encryptionReady;
        sendJson(response, ready ? 200 : 503, {
          status: ready ? "ready" : "not_ready",
          checks: { database: databaseReady ? "ok" : "error", encryption: encryptionReady ? "configured" : "missing" },
          timestamp: new Date().toISOString(),
        });
        return;
      }

      const cookies = parseCookies(request.headers.cookie);
      const token = cookies[cookieName(secureCookies)];
      const tokenHash = token ? hashSessionToken(token) : null;
      const user = tokenHash ? await database.getSessionUser(tokenHash) : null;

      if (await mcp.accountRoute(request, response, url, user)) return;

      if (authRoute && (method === "POST") && await rateLimited(`${ip}:${url.pathname}`, url.pathname.endsWith("/register") ? registrationRateLimit : 10, 15 * 60 * 1000)) {
        sendJson(response, 429, { error: "Слишком много попыток. Повторите позже." }, { "Retry-After": "900" });
        return;
      }

      if (method === "POST" && url.pathname === "/api/auth/register") {
        const body = await readJson(request);
        const email = normalizeEmail(body?.email);
        const password = body?.password;
        const age = body?.age;
        if (!Number.isInteger(age) || age < 0 || age > 120) {
          sendJson(response, 400, { error: "Укажите возраст целым числом от 0 до 120 лет." });
          return;
        }
        if (!isValidEmail(email)) {
          sendJson(response, 400, { error: "Укажите корректный адрес электронной почты." });
          return;
        }
        if (typeof password !== "string" || password.length < 12 || password.length > 256) {
          sendJson(response, 400, { error: "Пароль должен содержать от 12 до 256 символов." });
          return;
        }
        const credentials = await hashPassword(password);
        const account = { id: randomUUID(), email, salt: credentials.salt, passwordHash: credentials.passwordHash, createdAt: new Date().toISOString(), age };
        try {
          await database.createUser(account);
        } catch (error) {
          // SQLite driver error codes differ between Node releases. Confirm the
          // unique-email condition from the database instead of matching a code.
          if (await database.getUserByEmail(email)) {
            sendJson(response, 409, { error: "Аккаунт с таким адресом уже существует." });
            return;
          }
          throw error;
        }
        const sessionToken = createSessionToken();
        await database.createSession(hashSessionToken(sessionToken), account.id, Date.now() + SESSION_TTL_MS, new Date().toISOString());
        await database.deleteExpiredSessions();
        sendJson(response, 201, { user: { id: account.id, email, createdAt: account.createdAt, age } }, { "Set-Cookie": sessionCookie(sessionToken, secureCookies) });
        return;
      }

      if (method === "POST" && url.pathname === "/api/auth/login") {
        const body = await readJson(request);
        const email = normalizeEmail(body?.email);
        const password = body?.password;
        const account = isValidEmail(email) && typeof password === "string" ? await database.getUserByEmail(email) : null;
        const valid = account ? await verifyPassword(password, account.password_salt, account.password_hash) : false;
        if (!valid || !account) {
          sendJson(response, 401, { error: "Неверный адрес электронной почты или пароль." });
          return;
        }
        const sessionToken = createSessionToken();
        await database.createSession(hashSessionToken(sessionToken), account.id, Date.now() + SESSION_TTL_MS, new Date().toISOString());
        await database.deleteExpiredSessions();
        sendJson(response, 200, { user: { id: account.id, email: account.email, createdAt: account.created_at, age: account.age ?? null } }, { "Set-Cookie": sessionCookie(sessionToken, secureCookies) });
        return;
      }

      if (method === "PATCH" && url.pathname === "/api/auth/profile") {
        if (!user) { sendJson(response, 401, { error: "Требуется вход в аккаунт." }); return; }
        const body = await readJson(request);
        const age = body?.age;
        if (!Number.isInteger(age) || age < 0 || age > 120) {
          sendJson(response, 400, { error: "Укажите возраст целым числом от 0 до 120 лет." });
          return;
        }
        await database.updateUserAge(user.id, age);
        sendJson(response, 200, { user: { id: user.id, email: user.email, createdAt: user.created_at, age } });
        return;
      }

      if (method === "POST" && url.pathname === "/api/auth/logout") {
        if (tokenHash) await database.deleteSession(tokenHash);
        sendJson(response, 200, { ok: true }, { "Set-Cookie": clearSessionCookie(secureCookies) });
        return;
      }

      if (method === "GET" && url.pathname === "/api/auth/me") {
        sendJson(response, 200, { user: user ? { id: user.id, email: user.email, createdAt: user.created_at, age: user.age ?? null } : null });
        return;
      }

      if (method === "GET" && url.pathname === "/api/sync/changes") {
        if (!user) {
          sendJson(response, 401, { error: "Требуется вход в аккаунт." });
          return;
        }
        const after = Number(url.searchParams.get("after") ?? 0);
        if (!Number.isSafeInteger(after) || after < 0) {
          sendJson(response, 400, { error: "Некорректная ревизия журнала." });
          return;
        }
        sendJson(response, 200, { changes: await database.listChanges(user.id, after, 100) });
        return;
      }

      if (method === "GET" && url.pathname === "/api/sync/status") {
        if (!user) {
          sendJson(response, 401, { error: "Требуется вход в аккаунт." });
          return;
        }
        const metadata = await database.getBackupMetadata(user.id);
        sendJson(response, 200, {
          revision: metadata?.revision ?? null,
          updatedAt: metadata?.updated_at ?? null,
        });
        return;
      }

      if (url.pathname === "/api/data" && (method === "GET" || method === "PUT")) {
        if (!user) {
          sendJson(response, 401, { error: "Требуется вход в аккаунт." });
          return;
        }
        if (method === "GET") {
          const data = await loadAccountData(database, user.id, encryptionKey);
          sendJson(response, 200, data, data.revision === null ? {} : { ETag: `"${data.revision}"` });
          return;
        }
        const body = await readJson(request);
        const validationError = backupValidationError(body?.payload);
        if (validationError) {
          sendJson(response, 400, { error: validationError });
          return;
        }
        if (!isOperationId(body.operationId)) {
          sendJson(response, 400, { error: "Для синхронизации требуется корректный идентификатор операции." });
          return;
        }
        if (body.expectedRevision !== null && (!Number.isInteger(body.expectedRevision) || body.expectedRevision < 1)) {
          sendJson(response, 400, { error: "Некорректная версия данных." });
          return;
        }
        const saved = await saveAccountData(database, user.id, encryptionKey, body.payload, body.expectedRevision, body.operationId);
        if (saved.conflict) {
          sendJson(response, 409, { error: saved.reason === "operation-id-reused"
            ? "Идентификатор операции уже использован для другого содержимого."
            : "Данные аккаунта изменились на другом устройстве. Сначала загрузите актуальную версию.", revision: saved.currentRevision });
          return;
        }
        sendJson(response, 200, { revision: saved.revision, duplicate: saved.duplicate });
        return;
      }

      if (url.pathname.startsWith("/api/")) {
        sendJson(response, 404, { error: "API endpoint not found." });
        return;
      }
      if (method === "GET" || method === "HEAD") {
        return serveStatic(request, response);
        return;
      }
      sendJson(response, 405, { error: "Method not allowed." });
    } catch (error) {
      if (!error.status) {
        console.error(JSON.stringify({ timestamp: new Date().toISOString(), level: "error", event: "request_failed", requestId, errorName: error?.name ?? "Error" }));
      }
      if (!response.headersSent) sendJson(response, error.status ?? 500, { error: error.status ? error.message : "Внутренняя ошибка сервера." });
      else response.destroy();
    }
  };
}
