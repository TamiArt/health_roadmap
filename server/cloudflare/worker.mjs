import { createRequestHandler } from "../request-handler.mjs";
import { parseEncryptionKey } from "../security.mjs";
import { McpStore } from "../mcp/store.mjs";
import { D1Database } from "./d1-database.mjs";

// Adapt the shared Node HTTP API to Fetch without importing node:http,
// node:fs or node:sqlite into the Worker bundle.
export async function fetchHandler(request, env) {
  const url = new URL(request.url);
  const database = new D1Database(env.HEALTH_DB);
  const encryptionKey = parseEncryptionKey(env.DATA_ENCRYPTION_KEY);
  const canonical = new URL(env.MCP_PUBLIC_ORIGIN).origin;
  // Do not trust client-supplied forwarded headers. Only the canonical
  // Worker and the explicitly configured Vercel Origin can submit API writes.
  const req = {
    method: request.method, url: url.pathname + url.search,
    headers: { ...Object.fromEntries(request.headers), host: url.host },
    socket: { remoteAddress: request.headers.get("cf-connecting-ip") ?? "unknown" },
    async *[Symbol.asyncIterator]() {
      if (!request.body) return;
      for await (const chunk of request.body) yield Buffer.from(chunk);
    },
  };
  let headers = new Headers(), body = null, finished = false, status = 500, onFinish;
  const res = {
    get headersSent() { return finished; },
    get statusCode() { return status; },
    setHeader(name, value) { headers.set(name, value); },
    writeHead(code, values = {}) { status = code; Object.entries(values).forEach(([k,v]) => headers.set(k,v)); },
    on(event, callback) { if (event === "finish") onFinish = callback; },
    end(value = null) { body = value; finished = true; onFinish?.(); },
    destroy() { finished = true; status = 500; body = null; },
  };
  const handler = createRequestHandler({
    database, encryptionKey, secureCookies: true, mcpPublicOrigin: canonical,
    mcpStore: new McpStore(database, false), frontendOrigin: env.FRONTEND_ORIGIN,
    rateLimited: database.rateLimited.bind(database),
    serveStatic: (_req, response) => { response.writeHead(404, { "Cache-Control": "no-store" }); response.end(); },
  });
  await handler(req, res);
  headers.set("X-Content-Type-Options", "nosniff");
  return new Response(request.method === "HEAD" ? null : body, { status, headers });
}
export default { async fetch(request, env) {
  try { return await fetchHandler(request, env); }
  catch { return new Response(JSON.stringify({ error: "Backend unavailable" }), { status: 503, headers: { "Content-Type": "application/json", "Cache-Control": "no-store" } }); }
} };
