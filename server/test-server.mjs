import { createAppServer } from "./app.mjs";

const server = createAppServer({
  databasePath: ":memory:",
  encryptionKey: Buffer.from("5f".repeat(32), "hex"),
  secureCookies: false,
  // All Playwright accounts share the loopback IP; keep production defaults unchanged.
  registrationRateLimit: 100,
  mcpPublicOrigin: "http://127.0.0.1:4173",
});
server.listen(3000, "127.0.0.1");
