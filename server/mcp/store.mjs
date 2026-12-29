// OAuth credentials are stored as hashes, never as plaintext bearer tokens.
export class McpStore {
  constructor(db, initialize = true) {
    this.db = db;
    if (initialize) db.exec(`
      CREATE TABLE IF NOT EXISTS mcp_clients (
        id TEXT PRIMARY KEY, name TEXT NOT NULL, redirects TEXT NOT NULL
      );
      CREATE TABLE IF NOT EXISTS mcp_codes (
        hash TEXT PRIMARY KEY, client_id TEXT NOT NULL REFERENCES mcp_clients(id),
        user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        redirect TEXT NOT NULL, challenge TEXT NOT NULL, scope TEXT NOT NULL, expires INTEGER NOT NULL
      );
      CREATE TABLE IF NOT EXISTS mcp_grants (
        id TEXT PRIMARY KEY, client_id TEXT NOT NULL REFERENCES mcp_clients(id),
        user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        scope TEXT NOT NULL, access_hash TEXT UNIQUE NOT NULL, refresh_hash TEXT UNIQUE NOT NULL,
        access_expires INTEGER NOT NULL, refresh_expires INTEGER NOT NULL
      );
      CREATE INDEX IF NOT EXISTS mcp_grants_user_idx ON mcp_grants(user_id);
      CREATE TABLE IF NOT EXISTS mcp_consent (
        hash TEXT PRIMARY KEY, expires INTEGER NOT NULL
      );
    `);
  }
  async register(id, name, redirects) {
    await this.db.prepare("INSERT INTO mcp_clients VALUES (?, ?, ?)").run(id, name, JSON.stringify(redirects));
  }
  async client(id) {
    const row = await this.db.prepare("SELECT * FROM mcp_clients WHERE id = ?").get(id);
    return row && { ...row, redirects: JSON.parse(row.redirects) };
  }
  async consent(hash, expires) {
    await this.db.prepare("DELETE FROM mcp_consent WHERE expires <= ?").run(Date.now());
    await this.db.prepare("INSERT INTO mcp_consent VALUES (?, ?)").run(hash, expires);
  }
  async consumeConsent(hash) {
    return !!await this.db.prepare("DELETE FROM mcp_consent WHERE hash = ? AND expires > ? RETURNING hash").get(hash, Date.now());
  }
  async code(hash, client, user, redirect, challenge, scope, expires) {
    await this.db.prepare("DELETE FROM mcp_codes WHERE expires <= ?").run(Date.now());
    await this.db.prepare("INSERT INTO mcp_codes VALUES (?, ?, ?, ?, ?, ?, ?)").run(hash, client, user, redirect, challenge, scope, expires);
  }
  async exchangeCode(hash, client, redirect, challenge) {
    return this.db.prepare("DELETE FROM mcp_codes WHERE hash = ? AND client_id = ? AND redirect = ? AND challenge = ? AND expires > ? RETURNING *")
      .get(hash, client, redirect, challenge, Date.now());
  }
  async grant(id, client, user, scope, access, refresh, accessExpires, refreshExpires) {
    await this.db.prepare("DELETE FROM mcp_grants WHERE refresh_expires <= ?").run(Date.now());
    await this.db.prepare("INSERT INTO mcp_grants VALUES (?, ?, ?, ?, ?, ?, ?, ?)").run(id, client, user, scope, access, refresh, accessExpires, refreshExpires);
  }
  async rotate(hash, client, access, refresh, accessExpires, refreshExpires) {
    return this.db.prepare("UPDATE mcp_grants SET access_hash = ?, refresh_hash = ?, access_expires = ?, refresh_expires = ? WHERE refresh_hash = ? AND client_id = ? AND refresh_expires > ? RETURNING scope")
      .get(access, refresh, accessExpires, refreshExpires, hash, client, Date.now());
  }
  async access(hash) {
    return this.db.prepare("SELECT id, user_id, scope FROM mcp_grants WHERE access_hash = ? AND access_expires > ?").get(hash, Date.now());
  }
  async list(user) {
    return this.db.prepare("SELECT g.id, c.name, g.scope, g.refresh_expires FROM mcp_grants g JOIN mcp_clients c ON c.id = g.client_id WHERE user_id = ? AND refresh_expires > ?").all(user, Date.now());
  }
  async revoke(user, id) {
    await this.db.prepare("DELETE FROM mcp_grants WHERE user_id = ? AND id = ?").run(user, id);
  }
}
