import type { LabResultEntry, LabIndicatorValue } from "./healthRecords";
import type { LifeStage } from "./labCatalog";

// Exact indicator names and explicit synonyms only; never match by substring
// (e.g. total/free hormones or a whole panel versus one component).
const aliases: readonly string[][] = [
  ["АМГ", "AMH", "Антимюллеров гормон", "Анти-Мюллеров гормон", "Антимюллеров гормон (АМГ)", "Anti-Müllerian hormone"],
  ["ФСГ", "FSH", "Фолликулостимулирующий гормон", "Фолликулостимулирующий гормон (ФСГ)"],
  ["ЛГ", "LH", "Лютеинизирующий гормон", "Лютеинизирующий гормон (ЛГ)"],
  ["Эстрадиол (Е2)", "Эстрадиол", "E2", "Estradiol"],
  ["ТТГ", "TSH", "Тиреотропный гормон"],
  ["Ферритин", "Ferritin"],
  ["Прогестерон", "Progesterone"],
  ["Пролактин", "Prolactin"],
  ["HbA1c", "Гликированный гемоглобин"],
  ["Глюкоза крови натощак", "Глюкоза натощак", "Fasting glucose"],
  ["Витамин D (25-OH)", "25-OH витамин D", "25(OH)D"],
];

function normalize(name: string): string {
  return name.normalize("NFKC").toLocaleLowerCase("ru").replace(/ё/g, "е").replace(/\s+/g, " ").trim();
}
const aliasKeys = new Map(aliases.flatMap(group => group.map(name => [normalize(name), normalize(group[0])] as const)));
function indicatorKey(name: string): string {
  const key = normalize(name);
  return aliasKeys.get(key) ?? key;
}

export type ProjectedLabValue = LabIndicatorValue & {
  reportId: string;
  reportName: string;
  date: string;
};

/** A read-only view of reports for one profile. Nothing is persisted or copied into measurements. */
export function projectLabResults(stages: readonly LifeStage[], reports: readonly LabResultEntry[]): Map<string, ProjectedLabValue[]> {
  const byName = new Map<string, ProjectedLabValue[]>();
  for (const report of reports) {
    for (const indicator of report.indicators) {
      const key = indicatorKey(indicator.name);
      const value = { ...indicator, reportId: report.id, reportName: report.testName, date: report.date };
      const existing = byName.get(key);
      if (existing) existing.push(value);
      else byName.set(key, [value]);
    }
  }
  const result = new Map<string, ProjectedLabValue[]>();
  for (const stage of stages) {
    for (const test of stage.tests) {
      const values = byName.get(indicatorKey(test.name));
      if (values?.length) result.set(test.id, [...values].sort((a, b) => b.date.localeCompare(a.date)));
    }
  }
  return result;
}
