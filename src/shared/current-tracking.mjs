// Shared validation for frontend imports, backup API and MCP writes.
export function validTracking(record) {
  if (!record || typeof record !== "object" || Array.isArray(record) ||
      typeof record.id !== "string" || !record.id.trim() ||
      typeof record.date !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(record.date) ||
      typeof record.time !== "string" || !/^([01]\d|2[0-3]):[0-5]\d$/.test(record.time)) return false;
  const date = new Date(record.date + "T00:00:00Z");
  if (!Number.isFinite(date.getTime()) || date.toISOString().slice(0, 10) !== record.date) return false;
  const { temperature, glucose, medication } = record;
  if (temperature === undefined && glucose === undefined && medication === undefined) return false;
  if (temperature !== undefined && (!Number.isFinite(temperature) || temperature <= 0)) return false;
  if (glucose !== undefined && (!glucose || !Number.isFinite(glucose.value) || glucose.value < 0 ||
      !["mmol/L", "mg/dL"].includes(glucose.unit))) return false;
  if (medication !== undefined && (!medication || typeof medication.name !== "string" ||
      !medication.name.trim() || medication.name.length > 120 ||
      typeof medication.dose !== "string" || medication.dose.length > 120)) return false;
  return true;
}
