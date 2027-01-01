// Only protocol calls use CORS. OAuth consent is a same-origin HTML form;
// account APIs never receive cross-origin privileges from this module.
const chatOrigins = new Set(["https://chatgpt.com", "https://chat.openai.com"]);
const allowedHeaders = ["Authorization", "Content-Type", "Accept", "MCP-Protocol-Version", "MCP-Session-Id", "Last-Event-ID"];
const allowedHeaderNames = new Set(allowedHeaders.map(header => header.toLowerCase()));

export function protocolOrigin(req, res, publicOrigin, methods, frontendOrigin) {
  const origin = req.headers.origin;
  const allowed = typeof origin === "string" && (origin === publicOrigin || origin === frontendOrigin || chatOrigins.has(origin));
  // Metadata is public and can be viewed via cross-origin navigation, but
  // only trusted origins may read it from JavaScript using CORS.
  if (!allowed && origin !== undefined) return false;
  if (origin === undefined) return req.method !== "OPTIONS";
  res.setHeader("Access-Control-Allow-Origin", origin);
  res.setHeader("Access-Control-Allow-Methods", methods.join(", "));
  res.setHeader("Access-Control-Allow-Headers", allowedHeaders.join(", "));
  res.setHeader("Access-Control-Expose-Headers", "WWW-Authenticate, Retry-After, MCP-Protocol-Version, Allow");
  res.setHeader("Vary", "Origin");
  if (req.method !== "OPTIONS") return true;
  const requestedMethod = req.headers["access-control-request-method"];
  const requestedHeaders = String(req.headers["access-control-request-headers"] ?? "")
    .split(",").map(header => header.trim().toLowerCase()).filter(Boolean);
  if (!methods.includes(requestedMethod) || requestedHeaders.some(header => !allowedHeaderNames.has(header))) return false;
  res.setHeader("Vary", "Origin, Access-Control-Request-Method, Access-Control-Request-Headers");
  res.setHeader("Access-Control-Max-Age", "600");
  res.writeHead(204);
  res.end();
  return true;
}
