import { validTracking, type TrackingRecord } from "../shared/current-tracking.mjs";
export type { TrackingRecord };
export type TrackingDraft = { date: string; time: string; temperature: string; glucose: string; unit: "mmol/L" | "mg/dL"; medication: string; dose: string };
export function localDate(now: Date) {
  return [String(now.getFullYear()).padStart(4, "0"), String(now.getMonth() + 1).padStart(2, "0"), String(now.getDate()).padStart(2, "0")].join("-");
}
export function freshDraft(now = new Date()): TrackingDraft {
  return { date: localDate(now), time: now.toTimeString().slice(0, 5), temperature: "", glucose: "", unit: "mmol/L", medication: "", dose: "" };
}
export function toTrackingRecord(draft: TrackingDraft, id: string): TrackingRecord | null {
  const record: TrackingRecord = {
    id, date: draft.date, time: draft.time,
    ...(draft.temperature.trim() ? { temperature: Number(draft.temperature.replace(",", ".")) } : {}),
    ...(draft.glucose.trim() ? { glucose: { value: Number(draft.glucose.replace(",", ".")), unit: draft.unit } } : {}),
    ...(draft.medication.trim() || draft.dose.trim() ? { medication: { name: draft.medication.trim(), dose: draft.dose.trim() } } : {}),
  };
  return validTracking(record) ? record : null;
}
export function filterTracking(records: TrackingRecord[], from: string, to: string, fromTime = "", toTime = "") {
  return records.filter(record => (!from || record.date >= from) && (!to || record.date <= to) && (!fromTime || record.time >= fromTime) && (!toTime || record.time <= toTime))
    .sort((a, b) => (a.date + a.time).localeCompare(b.date + b.time));
}
export function periodStart(days: number, now = new Date()) {
  const date = new Date(now);
  date.setDate(date.getDate() - days + 1);
  return localDate(date);
}
