import { randomUUID, createHash } from "node:crypto";

// Each D1 row is below the 2 MB limit. 20 MiB keeps an atomic snapshot
// within the Free plan's query and Worker memory budgets.
export const MAX_CLOUD_SNAPSHOT = 20 * 1024 * 1024;
const CHUNK_BYTES = 1024 * 1024;
const bindValue = value => Buffer.isBuffer(value) ? value.buffer.slice(value.byteOffset, value.byteOffset + value.byteLength) : value;
const binary = value => Buffer.from(value);
export class D1Database {
  constructor(binding) {
    this.binding = binding;
    this.database = this; // common prepared-statement interface for MCP
  }
  statement(sql, ...args) {
    const prepared = this.binding.prepare(sql);
    return args.length ? prepared.bind(...args.map(bindValue)) : prepared;
  }
  prepare(sql) {
    return {
      get: async (...args) => (await this.statement(sql, ...args).first()) ?? undefined,
      all: async (...args) => (await this.statement(sql, ...args).all()).results,
      run: async (...args) => this.statement(sql, ...args).run(),
    };
  }
  async createUser(user) {
    await this.prepare("INSERT INTO users (id,email,password_salt,password_hash,created_at,age) VALUES (?,?,?,?,?,?)").run(user.id, user.email, user.salt, user.passwordHash, user.createdAt, user.age ?? null);
  }
  async getUserByEmail(email) {
    const row = await this.prepare("SELECT * FROM users WHERE email = ?").get(email);
    return row && { ...row, password_salt: binary(row.password_salt), password_hash: binary(row.password_hash) };
  }
  getUserById(id) { return this.prepare("SELECT id, email, created_at, age FROM users WHERE id = ?").get(id); }
  updateUserAge(id, age) { return this.prepare("UPDATE users SET age = ? WHERE id = ?").run(age, id); }
  createSession(hash, user, expires, created) { return this.prepare("INSERT INTO sessions VALUES (?, ?, ?, ?)").run(hash, user, expires, created); }
  getSessionUser(hash, now = Date.now()) { return this.prepare("SELECT users.id, users.email, users.created_at, users.age FROM sessions JOIN users ON users.id = sessions.user_id WHERE sessions.token_hash = ? AND sessions.expires_at > ?").get(hash, now); }
  deleteSession(hash) { return this.prepare("DELETE FROM sessions WHERE token_hash = ?").run(hash); }
  deleteExpiredSessions(now = Date.now()) { return this.prepare("DELETE FROM sessions WHERE expires_at <= ?").run(now); }
  async getBackup(userId) {
    const [metadata, chunks] = await this.binding.batch([
      this.statement("SELECT * FROM user_backups WHERE user_id = ?", userId),
      this.statement("SELECT chunk_index, payload FROM backup_chunks WHERE user_id = ? ORDER BY chunk_index", userId),
    ]);
    const row = metadata.results[0];
    if (!row) return undefined;
    if (chunks.results.length !== row.chunk_count || chunks.results.some((chunk, index) => chunk.chunk_index !== index)) throw new Error("Incomplete encrypted snapshot");
    return { ...row, encrypted_payload: Buffer.concat(chunks.results.map(chunk => Buffer.from(chunk.payload, "base64"))), iv: binary(row.iv), auth_tag: binary(row.auth_tag) };
  }
  getBackupMetadata(userId) { return this.prepare("SELECT revision, updated_at FROM user_backups WHERE user_id = ?").get(userId); }
  async saveBackup(userId, encrypted, expected, updated, operationId, requestHash, recordCount, summary = []) {
    if (encrypted.payload.length > MAX_CLOUD_SNAPSHOT) throw Object.assign(new Error("Облачная копия превышает 20 МиБ. Локальные данные сохранены."), { status: 413 });
    const token = randomUUID(), revision = (expected ?? 0) + 1;
    const parts = [];
    for (let start = 0; start < encrypted.payload.length; start += CHUNK_BYTES) parts.push(encrypted.payload.subarray(start, start + CHUNK_BYTES));
    const gate = "EXISTS (SELECT 1 FROM sync_operations WHERE user_id = ? AND operation_id = ? AND commit_token = ?)";
    const args = [userId, operationId, token];
    // D1 batch is atomic. Only the request that inserted its unique commit
    // token may replace the backup, even when a retry races the first write.
    const statements = [
      this.statement("INSERT INTO sync_operations (user_id,operation_id,request_hash,commit_token,revision,created_at) SELECT ?,?,?,?,?,? WHERE COALESCE((SELECT revision FROM user_backups WHERE user_id = ?),0) = ? ON CONFLICT DO NOTHING", userId, operationId, requestHash, token, revision, updated, userId, expected ?? 0),
      this.statement("INSERT INTO user_backups (user_id,chunk_count,iv,auth_tag,revision,updated_at) SELECT ?,?,?,?,?,? WHERE " + gate + " ON CONFLICT(user_id) DO UPDATE SET chunk_count=excluded.chunk_count,iv=excluded.iv,auth_tag=excluded.auth_tag,revision=excluded.revision,updated_at=excluded.updated_at", userId, parts.length, encrypted.iv, encrypted.authTag, revision, updated, ...args),
      this.statement("DELETE FROM backup_chunks WHERE user_id = ? AND " + gate, userId, ...args),
      ...parts.map((part, index) => this.statement("INSERT INTO backup_chunks (user_id,chunk_index,payload) SELECT ?,?,? WHERE " + gate, userId, index, part.toString("base64"), ...args)),
      this.statement("INSERT INTO change_log (user_id,revision,operation_id,created_at,record_count,request_hash,change_summary) SELECT ?,?,?,?,?,?,? WHERE " + gate, userId, revision, operationId, updated, recordCount, requestHash, JSON.stringify(summary), ...args),
    ];
    const result = await this.binding.batch(statements);
    if (result[0].meta.changes === 1) return { conflict: false, duplicate: false, revision };
    const previous = await this.prepare("SELECT request_hash, revision FROM sync_operations WHERE user_id = ? AND operation_id = ?").get(userId, operationId);
    if (previous) return previous.request_hash === requestHash ? { conflict: false, duplicate: true, revision: previous.revision } :
      { conflict: true, reason: "operation-id-reused", currentRevision: previous.revision };
    return { conflict: true, currentRevision: (await this.getBackupMetadata(userId))?.revision ?? null };
  }
  async listChanges(user, after = 0, limit = 100) {
    return (await this.prepare("SELECT revision,operation_id,created_at,record_count,change_summary FROM change_log WHERE user_id = ? AND revision > ? ORDER BY revision DESC LIMIT ?").all(user, after, limit)).map(row => ({ ...row, change_summary: JSON.parse(row.change_summary) }));
  }
  async healthCheck() {
    // Verify the expected schema, not merely D1 connectivity.
    const result = await this.prepare("SELECT count(*) AS count FROM sqlite_master WHERE type='table' AND name IN ('users','sessions','user_backups','backup_chunks','sync_operations','change_log','mcp_clients','mcp_codes','mcp_grants','mcp_consent','rate_limits')").get();
    return result.count === 11;
  }
  async rateLimited(key, limit, windowMs) {
    const now = Date.now();
    const hash = createHash("sha256").update(key).digest("hex");
    const row = await this.prepare("INSERT INTO rate_limits VALUES (?,1,?) ON CONFLICT(key) DO UPDATE SET count=CASE WHEN expires <= ? THEN 1 ELSE count+1 END, expires=CASE WHEN expires <= ? THEN excluded.expires ELSE expires END RETURNING count").get(hash, now + windowMs, now, now);
    // Limit storage growth with periodic deletion; no identifiers stored in clear.
    if (row.count === 1 && Math.random() < 0.02) await this.prepare("DELETE FROM rate_limits WHERE expires <= ?").run(now);
    return row.count > limit;
  }
}
