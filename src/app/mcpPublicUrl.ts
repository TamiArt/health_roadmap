// The public MCP endpoint advertises its canonical OAuth metadata even
// without an account session. Recover only this server's resource path.
export function mcpUrlFromChallenge(header: string | null): string | null {
  const match = /\bresource_metadata="([^"]+)"/i.exec(header ?? "");
  if (!match) return null;
  try {
    const metadata = new URL(match[1]);
    const local = ["localhost", "127.0.0.1", "[::1]"].includes(metadata.hostname);
    if (metadata.username || metadata.password || metadata.search || metadata.hash ||
      (metadata.protocol !== "https:" && !(local && metadata.protocol === "http:")) ||
      !["/.well-known/oauth-protected-resource/mcp", "/.well-known/oauth-protected-resource/api/mcp"].includes(metadata.pathname)) return null;
    return metadata.origin + metadata.pathname.slice("/.well-known/oauth-protected-resource".length);
  } catch { return null; }
}

export async function discoverMcpUrl(): Promise<string | null> {
  const response = await fetch("/mcp", { credentials: "omit", cache: "no-store" });
  if (response.status === 404) return null;
  if (response.status !== 401) throw new Error("Не удалось проверить адрес MCP.");
  const url = mcpUrlFromChallenge(response.headers.get("WWW-Authenticate"));
  if (!url) throw new Error("Сервер не сообщил публичный адрес MCP.");
  return url;
}

// Never advertise the SPA root as an MCP transport, even if an older
// Worker still returns it as frontendUrl. Prefer the dedicated Vercel
// endpoint, with the canonical Worker endpoint as a separate alternative.
export function selectMcpEndpoints(status: { url: string | null; frontendUrl?: string | null; fallbackUrl?: string | null }) {
  const valid = (value?: string | null): string | null => {
    if (!value) return null;
    try {
      const url = new URL(value);
      const local = ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname);
      if (url.username || url.password || url.search || url.hash ||
        (url.protocol !== "https:" && !(local && url.protocol === "http:")) ||
        !["/mcp", "/api/mcp"].includes(url.pathname)) return null;
      return url.href;
    } catch { return null; }
  };
  const urls = [...new Set([valid(status.frontendUrl), valid(status.fallbackUrl), valid(status.url)].filter((url): url is string => url !== null))];
  return { url: urls[0] ?? null, fallbackUrl: urls[1] ?? null };
}
