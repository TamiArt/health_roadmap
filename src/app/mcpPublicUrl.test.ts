import { describe, expect, it } from "vitest";
import { mcpUrlFromChallenge, selectMcpEndpoints } from "./mcpPublicUrl";

describe("MCP public URL discovery", () => {
  it("uses the canonical worker origin advertised by the server, not the frontend proxy", () => {
    expect(mcpUrlFromChallenge('Bearer resource_metadata="https://worker.example/.well-known/oauth-protected-resource/api/mcp"')).toBe("https://worker.example/api/mcp");
  });
  it("accepts the canonical root resource", () => {
    expect(mcpUrlFromChallenge('Bearer resource_metadata="https://worker.example/.well-known/oauth-protected-resource/mcp"')).toBe("https://worker.example/mcp");
  });
  it("allows loopback HTTP for local development", () => {
    expect(mcpUrlFromChallenge('Bearer resource_metadata="http://127.0.0.1:4173/.well-known/oauth-protected-resource/api/mcp"')).toBe("http://127.0.0.1:4173/api/mcp");
  });
  it.each([null, 'Bearer', 'Bearer resource_metadata="http://worker.example/.well-known/oauth-protected-resource/api/mcp"', 'Bearer resource_metadata="https://a:b@worker.example/.well-known/oauth-protected-resource/api/mcp"', 'Bearer resource_metadata="https://worker.example/other"'])("rejects missing or invalid challenge %s", header => {
    expect(mcpUrlFromChallenge(header)).toBeNull();
  });
});

describe("MCP settings endpoint selection", () => {
  const worker = "https://worker.example/mcp";
  const site = "https://app.example";
  it("ignores a legacy SPA root and prefers the dedicated frontend endpoint", () => {
    expect(selectMcpEndpoints({ url: worker, frontendUrl: site + "/", fallbackUrl: site + "/mcp" }))
      .toEqual({ url: site + "/mcp", fallbackUrl: worker });
  });
  it("does not advertise a root, malformed URL or credential-bearing URL", () => {
    expect(selectMcpEndpoints({ url: worker, frontendUrl: site, fallbackUrl: "https://user:secret@app.example/mcp" }))
      .toEqual({ url: worker, fallbackUrl: null });
    expect(selectMcpEndpoints({ url: site, fallbackUrl: "invalid" })).toEqual({ url: null, fallbackUrl: null });
  });
  it("preserves local development and deduplicates identical endpoints", () => {
    const url = "http://127.0.0.1:4173/mcp";
    expect(selectMcpEndpoints({ url, fallbackUrl: url })).toEqual({ url, fallbackUrl: null });
  });
});
