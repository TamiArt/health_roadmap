import { createAppServer } from "./app.mjs";

const server = createAppServer({
  databasePath: ":memory:",
  encryptionKey: Buffer.from("5f".repeat(32), "hex"),
  secureCookies: false,
  mcpPublicOrigin: "http://127.0.0.1:4173",
});
server.listen(3000, "127.0.0.1");
