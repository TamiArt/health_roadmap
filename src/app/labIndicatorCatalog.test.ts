import { describe, expect, it } from "vitest";
import { LAB_PANEL_PRESETS, getLabPanelPreset } from "./labIndicatorCatalog";

describe("laboratory indicator catalogue", () => {
  it("keeps every preset uniquely identifiable and every indicator unit explicit", () => {
    const ids = LAB_PANEL_PRESETS.map(item => item.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const preset of LAB_PANEL_PRESETS) {
      expect(preset.indicators.length, preset.name).toBeGreaterThan(0);
      expect(new Set(preset.indicators.map(item => item.name)).size).toBe(preset.indicators.length);
      for (const indicator of preset.indicators) {
        expect(indicator.name.trim()).not.toBe("");
        expect(indicator.unit.trim()).not.toBe("");
      }
    }
  });

  it("includes the full blood count breakdown and conventional units", () => {
    const cbc = getLabPanelPreset("ОАК (общий анализ крови)");
    expect(cbc?.indicators.map(item => item.name)).toEqual(expect.arrayContaining([
      "Эритроциты (RBC)", "Гемоглобин (HGB)", "Гематокрит (HCT)",
      "MCV — средний объём эритроцита", "MCH — среднее содержание Hb",
      "MCHC — средняя концентрация Hb", "RDW-CV", "Ретикулоциты (RET)",
      "Лейкоциты (WBC)", "Нейтрофилы сегментоядерные", "Нейтрофилы палочкоядерные",
      "Лимфоциты", "Моноциты", "Эозинофилы", "Базофилы", "Тромбоциты (PLT)",
      "MPV — средний объём тромбоцита", "PCT — тромбокрит",
      "PDW — ширина распределения тромбоцитов", "СОЭ (ESR)",
    ]));
    expect(cbc?.indicators.find(item => item.name === "Гемоглобин (HGB)")?.unit).toBe("г/л");
    expect(cbc?.indicators.find(item => item.name === "Лейкоциты (WBC)")?.unit).toBe("×10⁹/л");
  });

  it("separates lipid profile components with their own units", () => {
    const lipid = getLabPanelPreset("Липидный профиль");
    expect(lipid?.indicators.map(item => item.name)).toEqual(expect.arrayContaining([
      "Холестерин общий", "ЛПВП (HDL)", "ЛПНП (LDL)", "ЛПОНП (VLDL)",
      "Триглицериды", "Индекс атерогенности",
    ]));
    expect(lipid?.indicators.find(item => item.name === "Триглицериды")?.unit).toBe("ммоль/л");
  });

  it("matches panel names without case sensitivity", () => {
    expect(getLabPanelPreset("оак (общий анализ крови)")?.id).toBe("cbc");
  });
});
