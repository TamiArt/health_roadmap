import { createHash } from "node:crypto";
import { decryptPayload, encryptPayload } from "./security.mjs";

export const hashJson = value => createHash("sha256").update(JSON.stringify(value)).digest("hex");
export const isOperationId = value => typeof value === "string" && /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value);

export async function loadAccountData(database, userId, encryptionKey) {
  const stored = await database.getBackup(userId);
  return stored ? { payload: decryptPayload(stored, encryptionKey), revision: stored.revision, updatedAt: stored.updated_at }
    : { payload: null, revision: null, updatedAt: null };
}

export async function saveAccountData(database, userId, encryptionKey, payload, expectedRevision, operationId, requestHash = hashJson(payload.records)) {
  const previous = (await loadAccountData(database, userId, encryptionKey)).payload?.records ?? {};
  const keys = new Set([...Object.keys(previous), ...Object.keys(payload.records)]);
  const changes = [...keys].filter(key => JSON.stringify(previous[key]) !== JSON.stringify(payload.records[key]))
    .map(key => key.startsWith("childHealth:") ? "childHealth" : key);
  const count = Object.values(payload.records).reduce((total, value) => total + (Array.isArray(value) ? value.length : 1), 0);
  return database.saveBackup(userId, encryptPayload(payload, encryptionKey), expectedRevision, new Date().toISOString(),
    operationId, requestHash, count, [...new Set(changes)].sort());
}
