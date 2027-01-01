import { createHash, randomUUID } from "node:crypto";
import { createSessionToken, hashSessionToken, normalizeEmail, verifyPassword } from "../security.mjs";
import { body, json } from "./http.mjs";

import { allowedConsentOrigin, consumeConsent, consentError, consentPage } from "./consent.mjs";

export const MCP_PATH = "/mcp";
export const LEGACY_MCP_PATH = "/api/mcp";
export const FRONTEND_MCP_PATH = "/mcp/frontend";
export const FRONTEND_ROOT_PATH = "/mcp/frontend-root";
export const mcpPaths = [MCP_PATH, LEGACY_MCP_PATH, FRONTEND_MCP_PATH, FRONTEND_ROOT_PATH];
const RESOURCE_METADATA = "/.well-known/oauth-protected-resource";
const AUTHORIZATION_METADATA = "/.well-known/oauth-authorization-server";
const oauthPaths = new Map([
  ["/authorize", "/authorize"], ["/oauth/token", "/token"], ["/oauth/register", "/register"],
  ...["/authorize", "/token", "/register"].map(path => [LEGACY_MCP_PATH + "/oauth" + path, path]),
]);
export const isOAuthPath = path => oauthPaths.has(path);
export const isMetadataPath = path => [RESOURCE_METADATA, ...mcpPaths.map(item => RESOURCE_METADATA + item), AUTHORIZATION_METADATA].includes(path);
export const isAuthorizationPath = path => oauthPaths.get(path) === "/authorize";
const scopes = ["health:read", "health:write"];
const oauthScopes = [...scopes, "offline_access"];
const TTL = 3600;
const REFRESH_MS = 30 * 86400000;
const proof = value => createHash("sha256").update(value).digest("base64url");
const invalid = (res, error = "invalid_request", status = 400) => json(res, status, { error });
const validRedirect = value => {
  try {
    const url = new URL(value);
    return !url.hash && !url.username && !url.password && /^[a-z0-9._:\[\]-]+$/i.test(url.host) && (url.protocol === "https:" ||
      (url.protocol === "http:" && ["127.0.0.1", "[::1]", "localhost"].includes(url.hostname)));
  } catch { return false; }
};

export function createOAuth({ database, store, origin, frontendOrigin, rateLimited }) {
  const resource = origin + MCP_PATH;
  // The old URL is an alias for the same account-scoped resource, not a
  // different audience or service. Preserve existing clients and grants.
  const aliases = new Map([[MCP_PATH, resource], [LEGACY_MCP_PATH, origin + LEGACY_MCP_PATH]]);
  if (frontendOrigin) {
    aliases.set(FRONTEND_MCP_PATH, frontendOrigin + "/mcp");
    aliases.set(FRONTEND_ROOT_PATH, frontendOrigin + "/");
  }
  const resources = [...aliases.values()];
  const validResource = value => resources.includes(value) || (frontendOrigin && value === frontendOrigin);
  const resourceMetadata = (path = MCP_PATH) => path === FRONTEND_ROOT_PATH && frontendOrigin ? frontendOrigin + RESOURCE_METADATA :
    path === FRONTEND_MCP_PATH && frontendOrigin ? frontendOrigin + RESOURCE_METADATA + MCP_PATH : origin + RESOURCE_METADATA + path;
  const metadata = { issuer: origin, authorization_endpoint: origin + "/authorize",
    token_endpoint: origin + "/oauth/token", registration_endpoint: origin + "/oauth/register",
    protected_resources: resources, response_types_supported: ["code"], response_modes_supported: ["query"],
    grant_types_supported: ["authorization_code", "refresh_token"],
    code_challenge_methods_supported: ["S256"], token_endpoint_auth_methods_supported: ["none"], scopes_supported: oauthScopes };
  async function authorization(params) {
    const client = typeof params.client_id === "string" && await store.client(params.client_id);
    const scope = params.scope ?? scopes.join(" ");
    if (!client || !client.redirects.includes(params.redirect_uri) || !validRedirect(params.redirect_uri) || params.response_type !== "code" ||
        typeof params.code_challenge !== "string" || !/^[A-Za-z0-9_-]{43}$/.test(params.code_challenge) ||
        params.code_challenge_method !== "S256" || (params.resource && !validResource(params.resource)) ||
        typeof scope !== "string" || !scope.split(" ").includes("health:read") ||
        scope.split(" ").some(item => !oauthScopes.includes(item)) ||
        (params.state !== undefined && (typeof params.state !== "string" || !params.state || params.state.length > 1024))) return null;
    return { client, scope: [...new Set(scope.split(" "))].join(" ") };
  }
  async function issue(res, client, user, scope) {
    const access = createSessionToken(), refresh = createSessionToken();
    await store.grant(randomUUID(), client, user, scope, hashSessionToken(access), hashSessionToken(refresh), Date.now() + TTL * 1000, Date.now() + REFRESH_MS);
    json(res, 200, { access_token: access, token_type: "Bearer", expires_in: TTL, refresh_token: refresh, scope });
  }
  async function route(req, res, url) {
    const path = url.pathname, method = req.method, endpoint = oauthPaths.get(path);
    if (method === "GET" && isMetadataPath(path) && path !== AUTHORIZATION_METADATA) {
      json(res, 200, { resource: aliases.get(path.slice(RESOURCE_METADATA.length)) ?? resource,
        authorization_servers: [origin], scopes_supported: scopes, bearer_methods_supported: ["header"] }); return true;
    }
    if (method === "GET" && path === AUTHORIZATION_METADATA) { json(res, 200, metadata); return true; }
    if (!endpoint) return false;
    if (endpoint === "/authorize" && method === "POST" && !allowedConsentOrigin(req, origin)) {
      consentError(req, res, 403, "Источник формы не подтверждён. Откройте подключение заново из ИИ-клиента.", "origin"); return true;
    }
    const ip = req.socket.remoteAddress ?? "unknown";
    if (await rateLimited("mcp:" + ip + ":" + method + ":" + endpoint, endpoint === "/authorize" && method === "POST" ? 10 : 120, 15 * 60000)) {
      if (endpoint === "/authorize") consentError(req, res, 429, "Слишком много попыток. Подождите 15 минут и начните подключение заново.", "rate_limit");
      else invalid(res, "temporarily_unavailable", 429);
      return true;
    }
    if (method === "POST" && endpoint === "/register") {
      const data = await body(req, "application/json");
      if (!Array.isArray(data?.redirect_uris) || !data.redirect_uris.length || data.redirect_uris.length > 10 ||
          data.redirect_uris.some(uri => typeof uri !== "string" || uri.length > 2048 || !validRedirect(uri)) ||
          (data.token_endpoint_auth_method && data.token_endpoint_auth_method !== "none") ||
          (data.grant_types && (!Array.isArray(data.grant_types) || data.grant_types.some(type => !metadata.grant_types_supported.includes(type)))) ||
          (data.response_types && (!Array.isArray(data.response_types) || data.response_types.some(type => type !== "code")))) {
        invalid(res, "invalid_client_metadata"); return true;
      }
      const id = randomUUID(), name = typeof data.client_name === "string" ? data.client_name.slice(0, 100) : "MCP client";
      await store.register(id, name, data.redirect_uris);
      json(res, 201, { client_id: id, client_name: name, redirect_uris: data.redirect_uris, token_endpoint_auth_method: "none",
        grant_types: metadata.grant_types_supported, response_types: ["code"] }); return true;
    }
    if (endpoint === "/authorize" && method === "GET") {
      const params = Object.fromEntries(url.searchParams);
      const auth = new Set(url.searchParams.keys()).size === [...url.searchParams.keys()].length && await authorization(params);
      if (!auth) { consentError(req, res, 400, "Запрос подключения недействителен. Начните подключение в ИИ-клиенте заново.", "invalid_authorization"); return true; }
      await consentPage(req, res, { store, origin, path, params, auth });
      return true;
    }
    if (endpoint === "/authorize" && method === "POST") {
      let data, params;
      try { data = await body(req, "application/x-www-form-urlencoded"); params = JSON.parse(data.request); }
      catch { consentError(req, res, 400, "Запрос повреждён. Начните подключение заново.", "invalid_form"); return true; }
      const auth = params && await authorization(params);
      if (!auth) { consentError(req, res, 400, "Запрос подключения недействителен. Начните подключение заново.", "invalid_authorization"); return true; }
      if (!await consumeConsent(req, store, origin, data.nonce, data.request)) {
        consentError(req, res, 403, "Срок действия формы истёк, она уже использована или браузер заблокировал cookies. Начните подключение заново в ИИ-клиенте.", "consent_expired_or_unbound"); return true;
      }
      const retry = async (message, reason) => {
        console.warn(JSON.stringify({ event: "mcp_oauth_failed", reason, requestId: req.requestId }));
        await consentPage(req, res, { store, origin, path, params, auth, message, status: 200 });
      };
      if (data.consent !== "yes") { await retry("Подтвердите разрешения для подключения.", "consent_missing"); return true; }
      const email = normalizeEmail(data.email);
      const user = email && email.length <= 254 && typeof data.password === "string" && data.password.length <= 256 && await database.getUserByEmail(email);
      if (!user || !await verifyPassword(data.password, user.password_salt, user.password_hash)) {
        await retry("Неверная электронная почта или пароль. Проверьте данные и попробуйте ещё раз.", "credentials"); return true;
      }
      const code = createSessionToken();
      await store.code(hashSessionToken(code), auth.client.id, user.id, params.redirect_uri, params.code_challenge, auth.scope, Date.now() + 120000);
      const target = new URL(params.redirect_uri); target.searchParams.set("code", code); if (params.state !== undefined) target.searchParams.set("state", params.state);
      res.writeHead(303, { Location: target.href, "Cache-Control": "no-store", "Referrer-Policy": "no-referrer" }); res.end(); return true;
    }
    if (method === "POST" && endpoint === "/token") {
      const data = await body(req, "application/x-www-form-urlencoded");
      if (!data.client_id || !await store.client(data.client_id) || (data.resource && !validResource(data.resource))) { invalid(res, "invalid_client"); return true; }
      if (data.grant_type === "authorization_code") {
        if (!data.code || !data.redirect_uri || !/^[A-Za-z0-9._~-]{43,128}$/.test(data.code_verifier ?? "")) { invalid(res, "invalid_grant"); return true; }
        const row = await store.exchangeCode(hashSessionToken(data.code), data.client_id, data.redirect_uri, proof(data.code_verifier));
        if (!row) { invalid(res, "invalid_grant"); return true; }
        await issue(res, row.client_id, row.user_id, row.scope); return true;
      }
      if (data.grant_type === "refresh_token" && data.refresh_token) {
        const access = createSessionToken(), refresh = createSessionToken();
        const row = await store.rotate(hashSessionToken(data.refresh_token), data.client_id, hashSessionToken(access), hashSessionToken(refresh), Date.now() + TTL * 1000, Date.now() + REFRESH_MS);
        if (!row) { invalid(res, "invalid_grant"); return true; }
        json(res, 200, { access_token: access, token_type: "Bearer", expires_in: TTL, refresh_token: refresh, scope: row.scope }); return true;
      }
      invalid(res, "unsupported_grant_type"); return true;
    }
    json(res, 404, { error: "not_found" }); return true;
  }
  return { route, resourceMetadata, resource, frontendResource: frontendOrigin ? frontendOrigin + "/" : null, fallbackResource: frontendOrigin ? frontendOrigin + "/mcp" : resource };
}
