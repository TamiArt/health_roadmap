import { validateLabMeasurement } from "./shared";

export const BLOOD_GROUP_VALUES = ["1", "2", "3", "4"] as const;
export const RH_FACTOR_VALUES = ["положительный", "отрицательный"] as const;

export type BloodGroupValue = typeof BLOOD_GROUP_VALUES[number];
export type RhFactorValue = typeof RH_FACTOR_VALUES[number];

/** Validate the two structured fields stored for the blood-group catalogue entry. */
export function validateBloodTypeResult(group: string, rhFactor: string, date: string): string | null {
  if (!(BLOOD_GROUP_VALUES as readonly string[]).includes(group)) {
    return "Выберите группу крови от 1 до 4.";
  }
  if (!(RH_FACTOR_VALUES as readonly string[]).includes(rhFactor)) {
    return "Выберите положительный или отрицательный резус-фактор.";
  }
  return validateLabMeasurement(group, date, rhFactor);
}

/** Human-readable presentation for the two structured values saved in a measurement. */
export function formatBloodTypeResult(group: string, rhFactor: string): string {
  const groupLabel: Record<string, string> = { "1": "I (1)", "2": "II (2)", "3": "III (3)", "4": "IV (4)" };
  const rhLabel: Record<string, string> = {
    положительный: "Rh+",
    отрицательный: "Rh−",
  };
  // Older backups stored a display-ready ABO label (for example "A(II)")
  // and Rh sign ("Rh+") instead of the current structured select values.
  // Preserve that legacy presentation without changing current numeric values.
  if (/^(?:O\(I\)|A\(II\)|B\(III\)|AB\(IV\))$/i.test(group.trim())) {
    const legacyRh = rhFactor === "положительный" ? "Rh+" : rhFactor === "отрицательный" ? "Rh−" : rhFactor.trim();
    return `${group.trim()} ${legacyRh}`;
  }
  return `${groupLabel[group] ?? group} · ${rhLabel[rhFactor] ?? rhFactor}`;
}
