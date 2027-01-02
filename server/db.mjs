import { mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { DatabaseSync } from "node:sqlite";

export class AppDatabase {
  constructor(filename) {
    if (filename !== ":memory:") mkdirSync(dirname(filename), { recursive: true });
    this.database = new DatabaseSync(filename);
    this.database.exec(`
      PRAGMA foreign_keys = ON;
      PRAGMA journal_mode = WAL;
      PRAGMA busy_timeout = 5000;
      CREATE TABLE IF NOT EXISTS users (
        id TEXT PRIMARY KEY,
        email TEXT NOT NULL UNIQUE,
        password_salt BLOB NOT NULL,
        password_hash BLOB NOT NULL,
        created_at TEXT NOT NULL
      );
      CREATE TABLE IF NOT EXISTS sessions (
        token_hash TEXT PRIMARY KEY,
        user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        expires_at INTEGER NOT NULL,
        created_at TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS sessions_user_id_idx ON sessions(user_id);
      CREATE TABLE IF NOT EXISTS user_backups (
        user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
        encrypted_payload BLOB NOT NULL,
        iv BLOB NOT NULL,
        auth_tag BLOB NOT NULL,
        revision INTEGER NOT NULL,
        updated_at TEXT NOT NULL
      );
      CREATE TABLE IF NOT EXISTS sync_operations (
        user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        operation_id TEXT NOT NULL,
        request_hash TEXT NOT NULL,
        revision INTEGER NOT NULL,
        created_at TEXT NOT NULL,
        PRIMARY KEY (user_id, operation_id)
      );
      CREATE TABLE IF NOT EXISTS change_log (
        user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        revision INTEGER NOT NULL,
        operation_id TEXT NOT NULL,
        created_at TEXT NOT NULL,
        record_count INTEGER NOT NULL,
        request_hash TEXT NOT NULL,
        change_summary TEXT NOT NULL DEFAULT '[]',
        PRIMARY KEY (user_id, revision),
        UNIQUE (user_id, operation_id)
      );
      CREATE INDEX IF NOT EXISTS change_log_user_revision_idx ON change_log(user_id, revision);
    `);
    const userColumns = this.database.prepare("PRAGMA table_info(users)").all();
    if (!userColumns.some(column => column.name === "age")) {
      this.database.exec("ALTER TABLE users ADD COLUMN age INTEGER");
    }
    const changeLogColumns = this.database.prepare("PRAGMA table_info(change_log)").all();
    if (!changeLogColumns.some(column => column.name === "change_summary")) {
      this.database.exec("ALTER TABLE change_log ADD COLUMN change_summary TEXT NOT NULL DEFAULT '[]'");
    }
    this.statements = {
      createUser: this.database.prepare("INSERT INTO users (id, email, password_salt, password_hash, created_at, age) VALUES (?, ?, ?, ?, ?, ?)"),
      userByEmail: this.database.prepare("SELECT id, email, password_salt, password_hash, created_at, age FROM users WHERE email = ?"),
      userById: this.database.prepare("SELECT id, email, created_at, age FROM users WHERE id = ?"),
      updateUserAge: this.database.prepare("UPDATE users SET age = ? WHERE id = ?"),
      createSession: this.database.prepare("INSERT INTO sessions (token_hash, user_id, expires_at, created_at) VALUES (?, ?, ?, ?)"),
      sessionUser: this.database.prepare("SELECT users.id, users.email, users.created_at, users.age FROM sessions JOIN users ON users.id = sessions.user_id WHERE sessions.token_hash = ? AND sessions.expires_at > ?"),
      deleteSession: this.database.prepare("DELETE FROM sessions WHERE token_hash = ?"),
      deleteExpiredSessions: this.database.prepare("DELETE FROM sessions WHERE expires_at <= ?"),
      backupByUser: this.database.prepare("SELECT encrypted_payload, iv, auth_tag, revision, updated_at FROM user_backups WHERE user_id = ?"),
      backupMetadataByUser: this.database.prepare("SELECT revision, updated_at FROM user_backups WHERE user_id = ?"),
      insertBackup: this.database.prepare("INSERT INTO user_backups (user_id, encrypted_payload, iv, auth_tag, revision, updated_at) VALUES (?, ?, ?, ?, 1, ?)"),
      updateBackup: this.database.prepare("UPDATE user_backups SET encrypted_payload = ?, iv = ?, auth_tag = ?, revision = ?, updated_at = ? WHERE user_id = ? AND revision = ?"),
    };
  }

  createUser(user) {
    this.statements.createUser.run(user.id, user.email, user.salt, user.passwordHash, user.createdAt, user.age ?? null);
  }

  getUserByEmail(email) {
    return this.statements.userByEmail.get(email);
  }

  getUserById(id) {
    return this.statements.userById.get(id);
  }

  updateUserAge(id, age) {
    return this.statements.updateUserAge.run(age, id);
  }

  createSession(tokenHash, userId, expiresAt, createdAt) {
    this.statements.createSession.run(tokenHash, userId, expiresAt, createdAt);
  }

  getSessionUser(tokenHash, now = Date.now()) {
    return this.statements.sessionUser.get(tokenHash, now);
  }

  deleteSession(tokenHash) {
    this.statements.deleteSession.run(tokenHash);
  }

  deleteExpiredSessions(now = Date.now()) {
    this.statements.deleteExpiredSessions.run(now);
  }

  getBackup(userId) {
    return this.statements.backupByUser.get(userId);
  }

  getBackupMetadata(userId) {
    return this.statements.backupMetadataByUser.get(userId) ?? null;
  }

  saveBackup(userId, encrypted, expectedRevision, updatedAt, operationId, requestHash, recordCount, changeSummary = []) {
    this.database.exec("BEGIN IMMEDIATE");
    try {
      const previousOperation = this.database.prepare(
        "SELECT request_hash, revision FROM sync_operations WHERE user_id = ? AND operation_id = ?",
      ).get(userId, operationId);
      if (previousOperation) {
        this.database.exec("COMMIT");
        if (previousOperation.request_hash !== requestHash) {
          return { conflict: true, reason: "operation-id-reused", currentRevision: previousOperation.revision };
        }
        return { conflict: false, duplicate: true, revision: previousOperation.revision };
      }
      const current = this.getBackup(userId);
      if (!current && expectedRevision !== null) {
        this.database.exec("ROLLBACK");
        return { conflict: true, currentRevision: null };
      }
      if (current && expectedRevision !== current.revision) {
        this.database.exec("ROLLBACK");
        return { conflict: true, currentRevision: current.revision };
      }
      const nextRevision = (current?.revision ?? 0) + 1;
      if (!current) {
        this.statements.insertBackup.run(userId, encrypted.payload, encrypted.iv, encrypted.authTag, updatedAt);
      } else {
        const result = this.statements.updateBackup.run(
          encrypted.payload, encrypted.iv, encrypted.authTag, nextRevision, updatedAt, userId, current.revision,
        );
        if (Number(result.changes) !== 1) {
          this.database.exec("ROLLBACK");
          return { conflict: true, currentRevision: this.getBackup(userId)?.revision ?? null };
        }
      }
      this.database.prepare(
        "INSERT INTO sync_operations (user_id, operation_id, request_hash, revision, created_at) VALUES (?, ?, ?, ?, ?)",
      ).run(userId, operationId, requestHash, nextRevision, updatedAt);
      this.database.prepare(
        "INSERT INTO change_log (user_id, revision, operation_id, created_at, record_count, request_hash, change_summary) VALUES (?, ?, ?, ?, ?, ?, ?)",
      ).run(userId, nextRevision, operationId, updatedAt, recordCount, requestHash, JSON.stringify(changeSummary));
      this.database.exec("COMMIT");
      return { conflict: false, duplicate: false, revision: nextRevision };
    } catch (error) {
      this.database.exec("ROLLBACK");
      throw error;
    }
  }

  listChanges(userId, afterRevision = 0, limit = 100) {
    return this.database.prepare(
      "SELECT revision, operation_id, created_at, record_count, change_summary FROM change_log WHERE user_id = ? AND revision > ? ORDER BY revision DESC LIMIT ?",
    ).all(userId, afterRevision, limit).map(row => ({ ...row, change_summary: JSON.parse(row.change_summary || "[]") }));
  }

  healthCheck() {
    const result = this.database.prepare("PRAGMA quick_check").get();
    return result?.quick_check === "ok";
  }

  healthCheck() {
    const result = this.database.prepare("PRAGMA quick_check").get();
    return result?.quick_check === "ok";
  }

  close() {
    this.database.close();
  }
}
