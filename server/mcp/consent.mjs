import { createHash } from "node:crypto";
import { createSessionToken } from "../security.mjs";
import { escapeHtml } from "./http.mjs";

const hash = value => createHash("sha256").update(value).digest("base64url");
const ttl = 10 * 60000;
const tokenPattern = /^[A-Za-z0-9_-]{43}$/;
const cookieName = (origin, nonce) => (origin.startsWith("https:") ? "__Host-" : "") + "lm_oauth_" + nonce.slice(0, 16);
const digest = (nonce, serialized, secret) => hash(JSON.stringify([nonce, serialized, secret]));

export function allowedConsentOrigin(req, origin) {
  return req.headers.origin === origin ||
    ((req.headers.origin === "null" || req.headers.origin === undefined) && req.headers["sec-fetch-site"] === "same-origin");
}

export async function consumeConsent(req, store, origin, nonce, serialized) {
  if (!tokenPattern.test(nonce ?? "")) return false;
  const name = cookieName(origin, nonce);
  const cookies = String(req.headers.cookie ?? "").split(";").map(item => item.trim());
  const matching = cookies.filter(item => item.startsWith(name + "="));
  const secret = matching.length === 1 ? matching[0].slice(name.length + 1) : "";
  return tokenPattern.test(secret) && await store.consumeConsent(digest(nonce, serialized, secret));
}

export function consentError(req, res, status, message, reason) {
  console.warn(JSON.stringify({ event: "mcp_oauth_failed", reason, requestId: req.requestId }));
  res.writeHead(status, { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store",
    "Referrer-Policy": "no-referrer", "Content-Security-Policy": "default-src 'none'; frame-ancestors 'none'; base-uri 'none'" });
  res.end(`<!doctype html><html lang="ru"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Life Maps — подключение ИИ</title><h1>Не удалось подключить ИИ</h1><p>${escapeHtml(message)}</p><p>Код запроса: ${escapeHtml(req.requestId ?? "")}</p></html>`);
}

export async function consentPage(req, res, { store, origin, path, params, auth, message = "", status = 200 }) {
  const nonce = createSessionToken(), secret = createSessionToken(), serialized = JSON.stringify(params);
  await store.consent(digest(nonce, serialized, secret), Date.now() + ttl);
  const callback = new URL(params.redirect_uri);
  const cookie = cookieName(origin, nonce) + "=" + secret + "; Path=/; HttpOnly; SameSite=Strict; Max-Age=600" +
    (origin.startsWith("https:") ? "; Secure" : "");
  res.writeHead(status, { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store", "Set-Cookie": cookie,
    "Content-Security-Policy": `default-src 'none'; form-action 'self' ${callback.origin}; frame-ancestors 'none'; base-uri 'none'; style-src 'unsafe-inline'`,
    "Referrer-Policy": "same-origin" });
  res.end(`<!doctype html><html lang="ru"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Доступ к Life Maps</title><style>body{font:16px system-ui;max-width:35rem;margin:2rem auto;padding:1rem}label{display:block;margin:1rem 0}input:not([type=checkbox]),button{box-sizing:border-box;width:100%;padding:.7rem;font:inherit}[role=alert]{padding:.8rem;background:#fff0e6;border:1px solid #963b18;border-radius:.5rem}</style><h1>Подключить ИИ к Life Maps</h1><p>Клиент: <strong>${escapeHtml(auth.client.name)}</strong> (${escapeHtml(callback.host)})</p><p>Разрешения: чтение медицинских записей всех профилей аккаунта${auth.scope.includes("health:write") ? " и добавление записей" : ""}. Данные будут передаваться выбранному ИИ-сервису.</p>${message ? `<p role="alert">${escapeHtml(message)} Код запроса: ${escapeHtml(req.requestId ?? "")}</p>` : ""}<form method="post" action="${path}"><input type="hidden" name="nonce" value="${nonce}"><input type="hidden" name="request" value="${escapeHtml(serialized)}"><label>Электронная почта<input type="email" name="email" autocomplete="username" required maxlength="254"></label><label>Пароль<input type="password" name="password" autocomplete="current-password" required maxlength="256"></label><label><input type="checkbox" name="consent" value="yes" required> Я разрешаю доступ указанному клиенту.</label><button>Разрешить доступ</button></form><p>Отказ: закройте страницу. Отозвать доступ можно в аккаунте Life Maps.</p></html>`);
}
