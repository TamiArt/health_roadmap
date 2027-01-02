import { describe, expect, it } from "vitest";
import { getLabStages } from "./labCatalog";
import { getLabIndicatorSearchTerms, projectLabResults } from "./labResultProjection";
import type { LabResultEntry } from "./healthRecords";

const stages = getLabStages();
const report: LabResultEntry = {
  id: "report-1", testId: "custom:panel", testName: "Панель гормонов",
  date: "2026-12-01", notes: "",
  indicators: [
    { id: "a", name: "  AMH  ", value: 1.2, unit: "нг/мл", referenceRange: "1–3" },
    { id: "b", name: "ФСГ", value: 10, unit: "мМЕ/мл" },
    { id: "c", name: "ТТГ + АТ-ТПО (панель)", value: 3, unit: "ед." },
    { id: "d", name: "Глюкоза после еды", value: 5, unit: "ммоль/л" },
  ],
};

describe("catalogue projection of lab reports", () => {
  it("matches exact indicators and explicit aliases, preserving source and units", () => {
    const result = projectLabResults(stages, [report]);
    expect(result.get("r6")).toEqual([{ ...report.indicators[0], reportId: report.id, reportName: report.testName, date: report.date }]);
    expect(result.get("r1")?.[0].value).toBe(10);
    expect(result.has("r11")).toBe(false);
    expect([...result.values()].flat().map(row => row.id)).not.toContain("d");
  });
  it("matches common Russian and English AMH spellings and makes them searchable by AMH or АМГ", () => {
    const variants = ["Антимюллеровый гормон", "Anti Mullerian hormone", "АМГ (антимюллеров гормон)"];
    const entries = variants.map((name, index) => ({
      ...report, id: `amh-${index}`, date: `2026-12-0${index + 1}`,
      indicators: [{ id: `amh-indicator-${index}`, name, value: 1 + index / 10, unit: "нг/мл" }],
    }));
    const projected = projectLabResults(stages, entries).get("r6") ?? [];
    expect(projected).toHaveLength(3);
    expect(projected.map(item => item.value)).toEqual([1.2, 1.1, 1]);
    const terms = getLabIndicatorSearchTerms("Антимюллеровый гормон").map(value => value.toLocaleLowerCase("ru"));
    expect(terms).toContain("amh");
    expect(terms).toContain("амг");
  });
  it("sorts original reports and reflects edits and deletion without mutating input", () => {
    const newer = { ...report, id: "report-2", date: "2026-12-02", indicators: [{ ...report.indicators[0], value: 1.3 }] };
    expect(projectLabResults(stages, [report, newer]).get("r6")?.map(row => row.value)).toEqual([1.3, 1.2]);
    expect(projectLabResults(stages, [newer]).get("r6")?.map(row => row.value)).toEqual([1.3]);
    expect(report.indicators[0].value).toBe(1.2);
    expect(projectLabResults(stages, []).size).toBe(0);
  });
});
