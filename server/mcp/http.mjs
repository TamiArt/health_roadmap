export function json(res, status, value, headers = {}) {
  res.writeHead(status, { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store", ...headers });
  res.end(JSON.stringify(value));
}

export async function body(req, type, limit = 32768) {
  if (req.headers["content-type"]?.split(";")[0].trim() !== type) throw Object.assign(new Error("Unsupported content type"), { status: 415 });
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > limit) throw Object.assign(new Error("Request too large"), { status: 413 });
    chunks.push(chunk);
  }
  const raw = Buffer.concat(chunks).toString("utf8");
  if (type === "application/x-www-form-urlencoded") {
    const params = new URLSearchParams(raw);
    if (new Set(params.keys()).size !== [...params.keys()].length) throw Object.assign(new Error("Duplicate parameter"), { status: 400 });
    return Object.fromEntries(params);
  }
  try { return JSON.parse(raw); } catch { throw Object.assign(new Error("Invalid JSON"), { status: 400 }); }
}

export const escapeHtml = value => String(value).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
