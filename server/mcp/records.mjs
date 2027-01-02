import { createHash } from "node:crypto";
import { hashJson, isOperationId, loadAccountData, saveAccountData } from "../account-data.mjs";
import { validateBackupPayload } from "../backup-validation.mjs";

import { collections, adultOnlyCollections, dashboardTool, healthDashboard } from "./dashboard.mjs";
export class HealthToolError extends Error {}
const fail = message => { throw new HealthToolError(message); };
const str = (value, max, required = true) => {
  if (typeof value !== "string" || value.length > max || (required && !value.trim())) fail("Invalid text field.");
  return value.trim();
};
const text = maxLength => ({ type: "string", maxLength });
const obj = (properties, required = Object.keys(properties)) => ({ type: "object", properties, required, additionalProperties: false });
const profile = { type: "string", description: "adult or a child ID returned by list_profiles" };
const op = { type: "string", format: "uuid", description: "Unique operation UUID; reuse only for retries of identical data." };
const date = { type: "string", format: "date" };
const page = { type: "integer", minimum: 0, maximum: 100000 };
const docs = { type: "array", maxItems: 3, items: obj({ name: text(255), mimeType: { enum: ["application/pdf", "image/jpeg", "image/png", "image/webp", "image/gif"] }, base64: { type: "string" } }) };
const tools = [
  dashboardTool,
  { name: "list_profiles", description: "List adult and child profiles in the authorized account. Only synchronized server data is visible.", inputSchema: obj({}) },
  { name: "list_health_records", description: "Read a page of health records for one profile and collection. Document bytes omitted.", inputSchema: obj({ profile, collection: { enum: collections }, offset: page }, ["profile", "collection"]) },
  { name: "read_health_document", description: "Read an original medical attachment by document ID in base64 chunks. Request only with user permission.", inputSchema: obj({ profile, collection: { enum: ["labUploads", "gynecologyLabUploads", "urologyLabUploads", "labResultEntries", "ultrasoundRecords", "vaccineRecords"] }, documentId: text(200), offset: { type: "integer", minimum: 0 } }, ["profile", "collection", "documentId"]) },
  { name: "append_current_tracking", description: "Add a confirmed temperature, glucose or medication observation (at least one). Adult profile only; date and local time required.", inputSchema: obj({ profile, operationId: op, date, time: { type: "string", pattern: "^([01][0-9]|2[0-3]):[0-5][0-9]$" }, temperature: { type: "number", description: "Degrees Celsius" }, glucose: obj({ value: { type: "number" }, unit: { enum: ["mmol/L", "mg/dL"] } }), medication: obj({ name: text(120), dose: text(120) }, ["name"]) }, ["profile", "operationId", "date", "time"]) },
  { name: "append_health_event", description: "Add a confirmed medical event, not a generated diagnosis. Never overwrites records.", inputSchema: obj({ profile, operationId: op, date, kind: { enum: ["operation", "fracture", "injury", "hospitalization", "diagnosis", "procedure", "other"] }, title: text(120), description: text(1000), facility: text(160) }) },
  { name: "append_illness_history", description: "Add a brief dated illness history entry to the selected adult or child profile. Only record facts explicitly provided by the user or contained in a supplied medical document. Do not invent diagnoses, dates, treatments or doctor conclusions. The author field must identify whether the user or AI entered the confirmed information.", inputSchema: obj({ profile, operationId: op, date, title: text(160), details: text(2000), doctorConclusion: text(2000), author: { enum: ["user", "ai"] } }, ["profile", "operationId", "date", "title", "details", "doctorConclusion", "author"]) },
  { name: "append_hereditary_condition", description: "Add a family-history entry for the selected adult or child profile: relationship, condition, operations and/or comment. Record only user-confirmed information; do not infer hereditary risk or diagnose the profile owner.", inputSchema: obj({ profile, operationId: op, relation: text(60), condition: text(160), procedures: text(500), notes: text(1500) }, ["profile", "operationId", "relation", "condition", "procedures", "notes"]) },
  { name: "append_lab_result", description: "Add a confirmed lab report and optional original PDF/image documents. Put each separately measured catalogue indicator in indicators using its standard name (for example АМГ/AMH, ФСГ/FSH, ЛГ/LH, ТТГ/TSH, ферритин). The app automatically links recognized indicator names and approved synonyms to their matching Health → Analyses catalogue cards and search; keep the original report testName, date, value and unit. Do not combine distinct indicators into one name or invent missing values/units.", inputSchema: obj({ profile, operationId: op, date, testName: text(120), notes: text(1000), indicators: { type: "array", minItems: 1, maxItems: 100, items: obj({ name: text(100), value: { type: "number" }, unit: text(24), referenceRange: text(60) }, ["name", "value", "unit"]) }, documents: docs }, ["profile", "operationId", "date", "testName", "notes", "indicators"]) },
  { name: "append_ultrasound", description: "Add a confirmed ultrasound report with optional original PDF/image attachments.", inputSchema: obj({ profile, operationId: op, date, type: text(120), doctorSurname: text(100), result: text(5000), documents: docs }, ["profile", "operationId", "date", "type", "doctorSurname", "result"]) },
].map(tool => ({ ...tool, annotations: { readOnlyHint: tool.name === dashboardTool.name || tool.name.startsWith("list_") || tool.name.startsWith("read_"), destructiveHint: false, idempotentHint: true, openWorldHint: false } }));

export function availableTools(scope) {
  return tools.filter(tool => tool.annotations.readOnlyHint || scope.split(" ").includes("health:write"));
}

function recordKey(records, id, collection) {
  if (!collections.includes(collection)) fail("Unknown collection.");
  if (id === "adult") return collection === "toothData" ? "adultToothData" : collection;
  if (adultOnlyCollections.has(collection)) fail("This collection is available only for the adult profile.");
  if (typeof id !== "string" || !records.children?.some(child => child.id === id)) fail("Unknown profile.");
  return `childHealth:${id}:${collection}`;
}

function withoutBlobs(value) {
  if (Array.isArray(value)) return value.map(withoutBlobs);
  if (value && typeof value === "object") {
    if (value.__lifeMapsBlob === true) return { mimeType: value.mimeType, bytesOmitted: true };
    return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, withoutBlobs(item)]));
  }
  return value;
}

function findDocument(value, id) {
  if (!value || typeof value !== "object" || value.__lifeMapsBlob === true) return null;
  if (value.id === id && value.blob?.__lifeMapsBlob === true) return value;
  for (const item of Object.values(value)) {
    const found = findDocument(item, id);
    if (found) return found;
  }
  return null;
}

function documents(input, id) {
  if (input === undefined) return [];
  if (!Array.isArray(input) || input.length > 3) fail("Maximum 3 documents.");
  return input.map((file, index) => {
    const mimeType = file?.mimeType;
    const base64 = file?.base64;
    if (!docs.items.properties.mimeType.enum.includes(mimeType) || typeof base64 !== "string" ||
        !base64.length || base64.length > 7 * 1024 * 1024 || Buffer.from(base64, "base64").toString("base64") !== base64) fail("Invalid document (maximum 5 MiB).");
    const buffer = Buffer.from(base64, "base64");
    const valid = mimeType === "application/pdf" ? buffer.subarray(0, 5).toString() === "%PDF-" :
      mimeType === "image/png" ? buffer.subarray(0, 8).equals(Buffer.from("89504e470d0a1a0a", "hex")) :
      mimeType === "image/jpeg" ? buffer.subarray(0, 3).equals(Buffer.from("ffd8ff", "hex")) :
      mimeType === "image/gif" ? ["GIF87a", "GIF89a"].includes(buffer.subarray(0, 6).toString()) :
      buffer.subarray(0, 4).toString() === "RIFF" && buffer.subarray(8, 12).toString() === "WEBP";
    if (!valid || buffer.length > 5 * 1024 * 1024) fail("Document content does not match allowed MIME type.");
    return { id: `${id}-doc-${index}`, name: str(file.name, 255), mimeType, blob: { __lifeMapsBlob: true, mimeType, base64 } };
  });
}

export async function callHealthTool({ database, encryptionKey, grant, name, args }) {
  const definition = availableTools(grant.scope).find(tool => tool.name === name);
  if (!definition) fail("Tool unavailable for this connection.");
  if (!args || typeof args !== "object" || Array.isArray(args) ||
      Object.keys(args).some(key => !Object.hasOwn(definition.inputSchema.properties, key))) fail("Invalid arguments.");
  const current = await loadAccountData(database, grant.user_id, encryptionKey);
  const records = current.payload?.records ?? {};
  if (name === dashboardTool.name) return healthDashboard(current, records, recordKey);
  if (name === "list_profiles") return { revision: current.revision, profiles: [{ id: "adult", name: "Adult" },
    ...(records.children ?? []).map(({ id, name }) => ({ id, name }))] };
  if (name === "list_health_records") {
    const key = recordKey(records, args.profile, args.collection);
    const value = records[key] ?? [];
    const rows = Array.isArray(value) ? value : Object.entries(value).map(([key, value]) => ({ key, value }));
    const offset = args.offset ?? 0;
    if (!Number.isSafeInteger(offset) || offset < 0 || offset > 100000) fail("Invalid offset.");
    let end = Math.min(rows.length, offset + 25);
    let result = withoutBlobs(rows.slice(offset, end));
    while (end > offset && JSON.stringify(result).length > 250000) { end--; result = withoutBlobs(rows.slice(offset, end)); }
    if (end === offset && offset < rows.length) fail("Record too large to return through MCP.");
    return { revision: current.revision, records: result, nextOffset: end < rows.length ? end : null };
  }
  if (name === "read_health_document") {
    if (!definition.inputSchema.properties.collection.enum.includes(args.collection)) fail("Unknown document collection.");
    const key = recordKey(records, args.profile, args.collection);
    const document = findDocument(records[key], str(args.documentId, 200));
    if (!document) fail("Document not found.");
    const offset = args.offset ?? 0, base64 = document.blob.base64;
    if (!Number.isSafeInteger(offset) || offset < 0 || offset % 4 || offset > base64.length) fail("Invalid base64 offset.");
    const end = Math.min(offset + 65536, base64.length);
    return { name: document.name, mimeType: document.blob.mimeType, base64: base64.slice(offset, end),
      nextOffset: end < base64.length ? end : null };
  }
  if (!isOperationId(args.operationId)) fail("A valid operationId UUID is required.");
  args = { ...args, operationId: args.operationId.toLowerCase() };
  // Namespace operation hash; the same UUID cannot be reused for a different operation.
  const canonical = value => Array.isArray(value) ? value.map(canonical) : value && typeof value === "object" ? Object.fromEntries(Object.keys(value).sort().map(key => [key, canonical(value[key])])) : value;
  const requestHash = hashJson(canonical({ source: "mcp", name, args }));
  const previous = await database.database.prepare("SELECT request_hash, revision FROM sync_operations WHERE user_id = ? AND operation_id = ?").get(grant.user_id, args.operationId);
  const id = createHash("sha256").update("mcp:" + args.operationId).digest("hex").slice(0, 32);
  if (previous) {
    if (previous.request_hash !== requestHash) fail("Operation ID already used with different data.");
    return { id, revision: previous.revision, duplicate: true };
  }
  const common = { id, date: str(args.date ?? new Date().toISOString().slice(0, 10), 10), _version: 1, _updatedAt: new Date().toISOString() };
  let collection, entry;
  if (name === "append_current_tracking") {
    collection = "currentTracking";
    entry = { ...common, time: args.time, ...(args.temperature === undefined ? {} : { temperature: args.temperature }),
      ...(args.glucose === undefined ? {} : { glucose: args.glucose }),
      ...(args.medication === undefined ? {} : { medication: { name: args.medication?.name, dose: args.medication?.dose ?? "" } }) };
  } else if (name === "append_health_event") {
    collection = "healthEvents";
    if (!definition.inputSchema.properties.kind.enum.includes(args.kind)) fail("Invalid event kind.");
    entry = { ...common, kind: args.kind, title: str(args.title, 120), description: str(args.description, 1000, false), facility: str(args.facility, 160, false) };
  } else if (name === "append_illness_history") {
    collection = "illnessHistory";
    entry = { ...common, title: str(args.title, 160), details: str(args.details, 2000, false),
      doctorConclusion: str(args.doctorConclusion, 2000, false), author: args.author };
  } else if (name === "append_hereditary_condition") {
    collection = "hereditaryConditions";
    const condition = str(args.condition, 160, false), procedures = str(args.procedures, 500, false), notes = str(args.notes, 1500, false);
    if (!condition && !procedures && !notes) fail("A condition, operation or comment is required.");
    entry = { ...common, relation: str(args.relation, 60), condition, procedures, notes };
  } else if (name === "append_lab_result") {
    collection = "labResultEntries";
    const testName = str(args.testName, 120);
    if (!Array.isArray(args.indicators) || !args.indicators.length || args.indicators.length > 100) fail("Supply 1–100 indicators.");
    entry = { ...common, testName, testId: `custom:${testName.toLowerCase()}`, notes: str(args.notes, 1000, false),
      indicators: args.indicators.map((item, index) => {
        if (!Number.isFinite(item?.value)) fail("Indicator must be numeric.");
        return { id: `${id}-i-${index}`, name: str(item.name, 100), value: item.value, unit: str(item.unit, 24), referenceRange: str(item.referenceRange ?? "", 60, false) };
      }), documents: documents(args.documents, id) };
  } else {
    collection = "ultrasoundRecords";
    entry = { ...common, type: str(args.type, 120), doctorSurname: str(args.doctorSurname, 100), result: str(args.result, 5000), attachments: documents(args.documents, id) };
  }
  const key = recordKey(records, args.profile, collection);
  const payload = { format: "life-maps-backup", schemaVersion: 1, exportedAt: new Date().toISOString(),
    records: { ...records, [key]: [...(records[key] ?? []), entry] } };
  if (!validateBackupPayload(payload)) fail("Invalid health record or profile.");
  if (Buffer.byteLength(JSON.stringify(payload)) > 100 * 1024 * 1024) fail("Account snapshot would exceed size limit.");
  const saved = await saveAccountData(database, grant.user_id, encryptionKey, payload, current.revision, args.operationId, requestHash);
  if (saved.conflict) fail("Concurrent change or reused operation ID; read latest data and retry.");
  return { id, revision: saved.revision, duplicate: saved.duplicate };
}
