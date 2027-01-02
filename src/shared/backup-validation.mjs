import { validTracking } from "./current-tracking.mjs";
const ALLOWED_KEYS = new Set([
  "lifeEvents", "familyMembers", "children", "familyEvents", "vaccineStatuses", "vaccineRecords",
  "preventiveChecklist", "adultToothData", "labUploads", "labMeasurements", "labCustomTests",
  "gynecologyLabUploads", "gynecologyLabMeasurements", "gynecologyLabCustomTests",
  "urologyLabUploads", "urologyLabMeasurements", "urologyLabCustomTests", "ultrasoundRecords",
  "healthEvents", "healthMonitoring", "currentTracking", "labResultEntries", "syncTombstones", "notificationSettings", "calendarEvents",
  "illnessHistory", "hereditaryConditions",
]);
const CHILD_KEY = /^childHealth:([a-zA-Z0-9_-]+):(vaccineStatuses|vaccineRecords|toothData|labUploads|labMeasurements|labCustomTests|gynecologyLabUploads|gynecologyLabMeasurements|gynecologyLabCustomTests|urologyLabUploads|urologyLabMeasurements|urologyLabCustomTests|ultrasoundRecords|healthEvents|healthMonitoring|labResultEntries|calendarEvents|illnessHistory|hereditaryConditions)$/;
const ARRAY_KEYS = new Set(["lifeEvents", "familyMembers", "children", "familyEvents", "healthEvents", "healthMonitoring", "currentTracking", "vaccineRecords", "calendarEvents", "labCustomTests", "gynecologyLabCustomTests", "urologyLabCustomTests", "ultrasoundRecords", "illnessHistory", "hereditaryConditions"]);
const DATE = /^\d{4}-\d{2}-\d{2}$/;

function isRecord(value) {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function uniqueIds(items) {
  const ids = items.map(item => isRecord(item) ? item.id : undefined);
  return ids.every(id => typeof id === "string" && id.trim().length > 0) && new Set(ids).size === ids.length;
}

function validDate(value) {
  if (typeof value !== "string" || !DATE.test(value)) return false;
  const date = new Date(value + "T00:00:00");
  return !Number.isNaN(date.getTime()) && date.getFullYear() === Number(value.slice(0, 4)) &&
    date.getMonth() + 1 === Number(value.slice(5, 7)) && date.getDate() === Number(value.slice(8, 10));
}

// Check canonical base64 without allocating a second copy or using a
// repeated-group regexp that can overflow on large medical attachments.
export function validBase64(value) {
  if (typeof value !== "string" || value.length % 4 !== 0) return false;
  const padding = value.endsWith("==") ? 2 : value.endsWith("=") ? 1 : 0;
  const content = padding ? value.slice(0, -padding) : value;
  if (/[^A-Za-z0-9+/]/.test(content)) return false;
  if (!padding) return true;
  const last = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/".indexOf(content.at(-1));
  return last >= 0 && (last & (padding === 2 ? 15 : 3)) === 0;
}

export function isAllowedRecordKey(key) {
  return ALLOWED_KEYS.has(key) || CHILD_KEY.test(key);
}

function isEncodedBlob(value) {
  return isRecord(value) && value.__lifeMapsBlob === true && typeof value.mimeType === "string" &&
    validBase64(value.base64);
}

function validateEncodedValues(value, depth = 0) {
  if (depth > 80) return false;
  if (Array.isArray(value)) return value.every(item => validateEncodedValues(item, depth + 1));
  if (!isRecord(value)) return true;
  if (Object.hasOwn(value, "__lifeMapsBlob")) return isEncodedBlob(value);
  return Object.entries(value).every(([key, item]) =>
    key !== "__proto__" && key !== "constructor" && key !== "prototype" &&
    validateEncodedValues(item, depth + 1));
}

function validateRecord(key, value) {
  const baseKey = key.startsWith("childHealth:") ? key.slice(key.lastIndexOf(":") + 1) : key;
  if (ARRAY_KEYS.has(baseKey)) {
    if (!Array.isArray(value) || !uniqueIds(value)) return false;
    if (baseKey === "illnessHistory") return value.every(item => isRecord(item) &&
      typeof item.id === "string" && validDate(item.date) &&
      typeof item.title === "string" && item.title.trim().length > 0 && item.title.length <= 160 &&
      typeof item.details === "string" && item.details.length <= 2000 &&
      typeof item.doctorConclusion === "string" && item.doctorConclusion.length <= 2000 &&
      ["user", "ai"].includes(item.author));
    if (baseKey === "hereditaryConditions") return value.every(item => isRecord(item) &&
      typeof item.id === "string" && typeof item.relation === "string" && item.relation.trim().length > 0 && item.relation.length <= 60 &&
      typeof item.condition === "string" && item.condition.length <= 160 &&
      typeof item.procedures === "string" && item.procedures.length <= 500 &&
      typeof item.notes === "string" && item.notes.length <= 1500);
    if (baseKey === "labCustomTests" || baseKey === "gynecologyLabCustomTests" || baseKey === "urologyLabCustomTests") {
      return value.every(test => isRecord(test) && typeof test.id === "string" && test.id.trim().length > 0 &&
        typeof test.name === "string" && test.name.trim().length > 0 && test.name.length <= 100 &&
        typeof test.what === "string" && test.what.length <= 300 &&
        typeof test.frequency === "string" && test.frequency.length <= 100 &&
        ["all", "f", "m"].includes(test.gender));
    }
    if (baseKey === "ultrasoundRecords") {
      return value.every(record => isRecord(record) && typeof record.id === "string" &&
        typeof record.type === "string" && record.type.trim().length > 0 && record.type.length <= 120 &&
        validDate(record.date) && typeof record.doctorSurname === "string" &&
        record.doctorSurname.trim().length > 0 && record.doctorSurname.length <= 100 &&
        typeof record.result === "string" && record.result.trim().length > 0 && record.result.length <= 5000 &&
        Array.isArray(record.attachments) && record.attachments.length <= 3 && uniqueIds(record.attachments) &&
        record.attachments.every(file => isRecord(file) && typeof file.name === "string" &&
          typeof file.mimeType === "string" && ["application/pdf", "image/png", "image/jpeg", "image/webp", "image/gif"].includes(file.mimeType) &&
          typeof file.name === "string" && file.name.length <= 255 &&
          isEncodedBlob(file.blob) && file.blob.mimeType === file.mimeType));
    }
    if (baseKey === "currentTracking") return value.every(validTracking);
    if (baseKey === "healthEvents" && value.some(item => !validDate(item.date))) return false;
    if (baseKey === "vaccineRecords") {
      return value.every(record => {
        if (typeof record.vaccineId !== "string" || typeof record.vaccineName !== "string" ||
            !validDate(record.date) || typeof record.dose !== "string" ||
            typeof record.facility !== "string" || typeof record.notes !== "string") return false;
        if (record.documents === undefined) return true;
        return Array.isArray(record.documents) && uniqueIds(record.documents) && record.documents.every(document =>
          isRecord(document) && typeof document.id === "string" && typeof document.name === "string" &&
          typeof document.mimeType === "string" && isEncodedBlob(document.blob));
      });
    }
    if (baseKey === "calendarEvents") return value.every(event => {
      const reminder = event.reminder;
      const types = new Set(["appointment", "examination", "lab", "vaccination", "medication", "treatment", "other"]);
      const statuses = new Set(["planned", "completed", "cancelled"]);
      const linkTypes = new Set(["health", "lab", "vaccine", "monitoring"]);
      return isRecord(event) && typeof event.id === "string" && event.id.length > 0 &&
        types.has(event.type) && statuses.has(event.status) &&
        typeof event.title === "string" && event.title.trim().length > 0 && event.title.length <= 120 &&
        validDate(event.date) && (event.endDate === "" || (validDate(event.endDate) && event.endDate >= event.date)) &&
        typeof event.time === "string" && (event.time === "" || /^([01]\d|2[0-3]):[0-5]\d$/.test(event.time)) &&
        typeof event.facility === "string" && event.facility.length <= 160 &&
        typeof event.details === "string" && event.details.length <= 1500 &&
        isRecord(reminder) && typeof reminder.enabled === "boolean" &&
        Number.isInteger(reminder.leadDays) && reminder.leadDays >= 0 && reminder.leadDays <= 365 &&
        typeof reminder.time === "string" && /^([01]\d|2[0-3]):[0-5]\d$/.test(reminder.time) &&
        (event.link === undefined || (isRecord(event.link) && linkTypes.has(event.link.type) &&
          typeof event.link.id === "string" && event.link.id.length > 0 &&
          typeof event.link.label === "string" && event.link.label.length <= 300)) &&
        typeof event.createdAt === "string" && !Number.isNaN(Date.parse(event.createdAt)) &&
        typeof event.updatedAt === "string" && !Number.isNaN(Date.parse(event.updatedAt));
    });
    if (baseKey === "healthMonitoring") return value.every(item => {
      const reminder = item.reminder;
      const readings = item.measurements ?? [];
      return (item.nextDueDate === undefined || item.nextDueDate === "" || validDate(item.nextDueDate)) &&
        (item.lastCheckedDate === undefined || item.lastCheckedDate === "" || validDate(item.lastCheckedDate)) &&
        (reminder === undefined || (isRecord(reminder) && typeof reminder.enabled === "boolean" &&
          Number.isInteger(reminder.leadDays) && reminder.leadDays >= 0 && reminder.leadDays <= 365 &&
          typeof reminder.time === "string" && /^([01]\d|2[0-3]):[0-5]\d$/.test(reminder.time))) &&
        Array.isArray(readings) && uniqueIds(readings) && readings.every(reading => isRecord(reading) &&
          validDate(reading.date) && typeof reading.value === "number" && Number.isFinite(reading.value) &&
          typeof reading.unit === "string");
    });
    return true;
  }
  if (baseKey === "labResultEntries") {
    return Array.isArray(value) && uniqueIds(value) && value.every(entry => {
      if (!isRecord(entry) || typeof entry.id !== "string" || !entry.id.trim() || typeof entry.testName !== "string" ||
          !validDate(entry.date) || !Array.isArray(entry.indicators) || entry.indicators.length === 0 || !uniqueIds(entry.indicators)) return false;
      if (!entry.indicators.every(item => isRecord(item) && typeof item.id === "string" &&
          typeof item.name === "string" && typeof item.value === "number" &&
          Number.isFinite(item.value) && typeof item.unit === "string")) return false;
      const validDocument = document => isRecord(document) &&
        typeof document.id === "string" && typeof document.name === "string" &&
        (typeof document.mimeType === "string" || document.mimeType === undefined) &&
        isEncodedBlob(document.blob);
      if (entry.document !== undefined && !validDocument(entry.document)) return false;
      if (entry.documents !== undefined &&
          (!Array.isArray(entry.documents) || !entry.documents.every(document => validDocument(document)))) return false;
      const documentIds = [...(entry.documents ?? []), ...(entry.document ? [entry.document] : [])];
      if (!uniqueIds(documentIds)) return false;
      return true;
    });
  }
  if (!isRecord(value)) return false;
  if (baseKey === "preventiveChecklist") return Object.values(value).every(item => typeof item === "boolean");
  if (baseKey === "syncTombstones") return Object.entries(value).every(([path, entries]) =>
    typeof path === "string" && path.length > 0 && path.length <= 256 && isRecord(entries) &&
    Object.entries(entries).every(([id, tombstone]) => typeof id === "string" && id.length > 0 &&
      isRecord(tombstone) && Number.isSafeInteger(tombstone.version) && tombstone.version >= 1 &&
      typeof tombstone.deletedAt === "string" && !Number.isNaN(Date.parse(tombstone.deletedAt))));
  if (["labMeasurements", "gynecologyLabMeasurements", "urologyLabMeasurements"].includes(baseKey)) return Object.values(value).every(items =>
    Array.isArray(items) && uniqueIds(items) && items.every(item => isRecord(item) &&
      typeof item.value === "string" && typeof item.unit === "string" && validDate(item.date)));
  if (["labUploads", "gynecologyLabUploads", "urologyLabUploads"].includes(baseKey)) return Object.values(value).every(items =>
    Array.isArray(items) && uniqueIds(items) && items.every(item => isRecord(item) && isEncodedBlob(item.blob)));
  return true;
}

// Return only fixed messages and known collection names, never values or profile IDs.
export function backupValidationError(payload) {
  if (!isRecord(payload) || payload.format !== "life-maps-backup" ||
      payload.schemaVersion !== 1 || !isRecord(payload.records)) return "Формат резервной копии не поддерживается.";
  const entries = Object.entries(payload.records);
  for (const [key, value] of entries) {
    if (!isAllowedRecordKey(key)) return "Неизвестный тип данных в резервной копии.";
    const baseKey = key.split(":").at(-1);
    if (!validateEncodedValues(value)) return "Некорректное кодирование вложения или структура резервной копии.";
    if (!validateRecord(key, value)) {
      const messages = {
        vaccineRecords: "Повреждена история вакцинации.",
        syncTombstones: "Журнал удалений содержит некорректные версии записей.",
        calendarEvents: "Повреждена запись календаря.",
        ultrasoundRecords: "Архив УЗИ повреждён.",
        healthEvents: "Повреждены даты медицинских событий или идентификаторы.",
        healthMonitoring: "Повреждена история значений наблюдений.",
        labResultEntries: "Повреждена история результатов анализов.",
        children: "Список профилей содержит некорректные или повторяющиеся идентификаторы.",
      };
      if (baseKey.toLowerCase().endsWith("labmeasurements")) return "Повреждены значения анализов.";
      if (baseKey.toLowerCase().endsWith("labuploads")) return "Повреждены вложения для исследования.";
      return messages[baseKey] ?? "Повреждена запись данных: " + baseKey + ".";
    }
  }
  const children = payload.records.children;
  const childList = Array.isArray(children) ? children : [];
  if (childList.length && (!uniqueIds(childList) || childList.some(item =>
    !isRecord(item) || typeof item.id !== "string" || !/^[a-zA-Z0-9_-]+$/.test(item.id)))) {
    return "Список профилей содержит некорректные или повторяющиеся идентификаторы.";
  }
  const childIds = new Set(childList.map(item => item.id));
  for (const [key] of entries) {
    const match = CHILD_KEY.exec(key);
    if (match && !childIds.has(match[1])) return "В резервной копии есть медицинские данные для отсутствующего профиля ребёнка.";
  }
  return null;
}

export function validateBackupPayload(payload) {
  return backupValidationError(payload) === null;
}
