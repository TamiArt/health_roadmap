export interface TrackingRecord {
  id: string;
  date: string;
  time: string;
  temperature?: number;
  glucose?: { value: number; unit: "mmol/L" | "mg/dL" };
  medication?: { name: string; dose: string };
}
export function validTracking(record: unknown): record is TrackingRecord;
