import { hashSessionToken } from "../security.mjs";
import { McpStore } from "./store.mjs";
import { createOAuth, LEGACY_MCP_PATH, mcpPaths, FRONTEND_MCP_PATH, FRONTEND_ROOT_PATH, isOAuthPath, isMetadataPath, isAuthorizationPath } from "./oauth.mjs";
import { body, json } from "./http.mjs";
import { protocolOrigin } from "./origin.mjs";
import { dashboardResource, readDashboardResource, dashboardTool } from "./dashboard.mjs";
import { availableTools, callHealthTool, HealthToolError } from "./records.mjs";

const versions = ["2025-11-25", "2025-06-18", "2025-03-26"];
const result = (id, value) => ({ jsonrpc: "2.0", id, result: value });
const error = (id, code, message) => ({ jsonrpc: "2.0", id, error: { code, message } });

export function createMcpRoutes({ database, encryptionKey, publicOrigin, frontendOrigin, rateLimited, store: providedStore }) {
  let origin;
  if (publicOrigin) {
    const url = new URL(publicOrigin);
    if (url.origin !== publicOrigin || url.username || url.password ||
        (url.protocol !== "https:" && !(url.protocol === "http:" && ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname)))) {
      throw new Error("MCP_PUBLIC_ORIGIN must be an HTTPS origin (HTTP loopback only for local development).");
    }
    origin = url.origin;
  }
  if (frontendOrigin) {
    const url = new URL(frontendOrigin);
    if (url.origin !== frontendOrigin || url.protocol !== "https:") throw new Error("FRONTEND_ORIGIN must be an HTTPS origin.");
  }
  const store = origin ? (providedStore ?? new McpStore(database.database)) : null;
  const oauth = store ? createOAuth({ database, store, origin, frontendOrigin, rateLimited }) : null;
  async function publicRoute(req, res, url) {
    const path = url.pathname;
    if (!mcpPaths.includes(path) && !isOAuthPath(path) && !isMetadataPath(path)) return false;
    if (!oauth || (!frontendOrigin && [FRONTEND_MCP_PATH, FRONTEND_ROOT_PATH].includes(path))) { json(res, 404, { error: "MCP is not configured" }); return true; }
    // Match JARVI's exact ChatGPT Origin allowlist for bearer-token
    // protocol endpoints; never extend it to the password/consent form.
    if (!isAuthorizationPath(path)) {
      const metadata = isMetadataPath(path);
      const methods = metadata ? ["GET"] : isOAuthPath(path) ? ["POST"] : ["GET", "POST"];
      const accepted = protocolOrigin(req, res, origin, methods, frontendOrigin);
      if (!accepted && !(metadata && req.method === "GET")) {
        json(res, 403, { error: "Origin rejected" }); return true;
      }
      if (req.method === "OPTIONS") return true;
    }
    if (await oauth.route(req, res, url)) return true;
    const authorization = req.headers.authorization ?? "";
    const match = /^Bearer ([A-Za-z0-9_-]{43})$/i.exec(authorization);
    const grant = match && await store.access(hashSessionToken(match[1]));
    if (!grant) {
      json(res, 401, { error: "invalid_token" }, { "WWW-Authenticate": `Bearer resource_metadata="${oauth.resourceMetadata(path)}"` }); return true;
    }
    if (await rateLimited("mcp:grant:" + grant.id, 240, 60000)) { json(res, 429, { error: "rate_limit" }); return true; }
    if (req.method !== "POST") { json(res, 405, { error: "Method not allowed" }, { Allow: "POST" }); return true; }
    const protocol = req.headers["mcp-protocol-version"];
    if (protocol && !versions.includes(protocol)) { json(res, 400, { error: "Unsupported MCP protocol version" }); return true; }
    let rpc;
    try { rpc = await body(req, "application/json", 22 * 1024 * 1024); }
    catch (cause) { json(res, cause.status ?? 400, error(null, -32700, "Invalid request body")); return true; }
    if (!rpc || Array.isArray(rpc) || rpc.jsonrpc !== "2.0" || typeof rpc.method !== "string" ||
        (rpc.id !== undefined && typeof rpc.id !== "string" && !Number.isSafeInteger(rpc.id))) {
      json(res, 400, error(null, -32600, "Invalid Request")); return true;
    }
    if (rpc.id === undefined) { res.writeHead(202, { "Cache-Control": "no-store" }); res.end(); return true; }
    let response;
    if (rpc.method === "initialize") {
      response = result(rpc.id, { protocolVersion: versions.includes(rpc.params?.protocolVersion) ? rpc.params.protocolVersion : versions[0],
        capabilities: { tools: {}, resources: {} }, serverInfo: { name: "life-maps-health", version: "1.0.0" },
        instructions: "Only use confirmed user-provided medical facts. Ask permission before writing. Do not infer diagnoses or missing lab values. Reads contain only synchronized account data." });
    } else if (rpc.method === "resources/list") response = result(rpc.id, { resources: [dashboardResource] });
    else if (rpc.method === "resources/read") {
      const resource = readDashboardResource(rpc.params?.uri);
      response = resource ? result(rpc.id, resource) : error(rpc.id, -32002, "Resource not found");
    } else if (rpc.method === "ping") response = result(rpc.id, {});
    else if (rpc.method === "tools/list") response = result(rpc.id, { tools: availableTools(grant.scope) });
    else if (rpc.method === "tools/call") {
      try {
        // Recheck after asynchronous body parsing, so a revoked grant cannot write.
        const active = await store.access(hashSessionToken(match[1]));
        if (!active) { json(res, 401, { error: "invalid_token" }, { "WWW-Authenticate": `Bearer resource_metadata="${oauth.resourceMetadata(path)}"` }); return true; }
        const data = await callHealthTool({ database, encryptionKey, grant: active, name: rpc.params?.name, args: rpc.params?.arguments ?? {} });
        response = result(rpc.id, { content: [{ type: "text", text: JSON.stringify(data) }],
          ...(rpc.params?.name === dashboardTool.name ? { structuredContent: data } : {}) });
      } catch (cause) {
        // Do not leak SQLite details or raw health data in internal errors.
        const message = cause instanceof HealthToolError ? cause.message : "Health operation failed.";
        response = result(rpc.id, { isError: true, content: [{ type: "text", text: message }] });
      }
    } else response = error(rpc.id, -32601, "Method not found");
    json(res, 200, response);
    return true;
  }
  async function accountRoute(req, res, url, user) {
    if (url.pathname !== LEGACY_MCP_PATH + "/connections") return false;
    if (!user) { json(res, 401, { error: "Login required" }); return true; }
    if (req.method === "GET") {
      json(res, 200, { url: oauth?.resource ?? null, frontendUrl: oauth?.frontendResource ?? null, fallbackUrl: oauth?.fallbackResource ?? null, connections: (await store?.list(user.id)) ?? [] }); return true;
    }
    if (req.method === "DELETE" && store) {
      const id = url.searchParams.get("id");
      if (!id) { json(res, 400, { error: "Connection ID required" }); return true; }
      await store.revoke(user.id, id); json(res, 200, { ok: true }); return true;
    }
    json(res, 405, { error: "Method not allowed" }); return true;
  }
  return { publicRoute, accountRoute };
}
