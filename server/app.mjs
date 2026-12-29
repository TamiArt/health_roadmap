import { createServer } from "node:http";
import { createReadStream, existsSync, statSync } from "node:fs";
import { extname, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { AppDatabase } from "./db.mjs";
import { parseEncryptionKey } from "./security.mjs";
import { createRequestHandler } from "./request-handler.mjs";
const projectRoot = resolve(fileURLToPath(new URL("..", import.meta.url)));
const contentTypes = {
  ".css": "text/css; charset=utf-8", ".html": "text/html; charset=utf-8",
  ".ico": "image/x-icon", ".js": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8", ".png": "image/png",
  ".svg": "image/svg+xml", ".webmanifest": "application/manifest+json",
  ".webp": "image/webp", ".woff2": "font/woff2",
};

function sendJson(response, status, payload, headers = {}) {
  response.writeHead(status, { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store", ...headers });
  response.end(JSON.stringify(payload));
}

function serveStatic(request, response) {
  const distRoot = resolve(projectRoot, "dist");
  if (!existsSync(distRoot)) {
    sendJson(response, 503, { error: "Frontend build is unavailable." });
    return;
  }
  let pathname;
  try {
    pathname = decodeURIComponent(new URL(request.url, "http://localhost").pathname);
  } catch {
    sendJson(response, 400, { error: "Invalid URL." });
    return;
  }
  const requested = pathname === "/" ? "index.html" : pathname.replace(/^\/+/, "");
  let filename = resolve(distRoot, requested);
  if (filename !== distRoot && !filename.startsWith(distRoot + sep)) {
    sendJson(response, 400, { error: "Invalid path." });
    return;
  }
  if (!existsSync(filename) || !statSync(filename).isFile()) filename = resolve(distRoot, "index.html");
  if (!existsSync(filename)) {
    sendJson(response, 404, { error: "Not found." });
    return;
  }
  response.writeHead(200, {
    "Content-Type": contentTypes[extname(filename)] ?? "application/octet-stream",
    "Cache-Control": filename.endsWith("index.html") ? "no-cache" : "public, max-age=31536000, immutable",
    "X-Content-Type-Options": "nosniff",
    "Referrer-Policy": "strict-origin-when-cross-origin",
  });
  createReadStream(filename).pipe(response);
}

export function createAppServer({
  databasePath = process.env.DATABASE_PATH ?? "./data/life-maps.sqlite",
  encryptionKey = parseEncryptionKey(process.env.DATA_ENCRYPTION_KEY),
  secureCookies = process.env.NODE_ENV === "production",
  mcpPublicOrigin = process.env.MCP_PUBLIC_ORIGIN,
  registrationRateLimit = 5,
} = {}) {
  const database = new AppDatabase(databasePath);
  const server = createServer(createRequestHandler({ database, encryptionKey, secureCookies, mcpPublicOrigin, registrationRateLimit, serveStatic }));
  server.on("close", () => database.close());
  return server;
}
