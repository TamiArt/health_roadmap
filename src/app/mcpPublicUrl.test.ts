import { describe, expect, it } from "vitest";
import { mcpUrlFromChallenge } from "./mcpPublicUrl";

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
