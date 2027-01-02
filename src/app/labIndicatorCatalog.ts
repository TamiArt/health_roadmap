/**
 * Structured indicator presets for common laboratory panels.
 * Units are conventional reporting units; always preserve the laboratory's
 * original unit and reference interval when entering a real result.
 */
export interface LabIndicatorPreset { name: string; unit: string; }
export interface LabPanelPreset { id: string; name: string; indicators: LabIndicatorPreset[]; }

const panel = (id: string, name: string, indicators: LabIndicatorPreset[]): LabPanelPreset => ({ id, name, indicators });
const item = (name: string, unit: string): LabIndicatorPreset => ({ name, unit });

export const LAB_PANEL_PRESETS: LabPanelPreset[] = [
  panel("cbc", "ОАК (общий анализ крови)", [
    item("Эритроциты (RBC)", "×10¹²/л"), item("Гемоглобин (HGB)", "г/л"),
    item("Гематокрит (HCT)", "%"), item("MCV — средний объём эритроцита", "фл"),
    item("MCH — среднее содержание Hb", "пг"), item("MCHC — средняя концентрация Hb", "г/л"),
    item("RDW-CV", "%"), item("RDW-SD", "фл"), item("Ретикулоциты (RET)", "%"),
    item("Ретикулоциты (абсолютные)", "×10⁹/л"), item("Лейкоциты (WBC)", "×10⁹/л"),
    item("Нейтрофилы сегментоядерные", "%"), item("Нейтрофилы палочкоядерные", "%"),
    item("Нейтрофилы абсолютные", "×10⁹/л"), item("Лимфоциты", "%"),
    item("Лимфоциты абсолютные", "×10⁹/л"), item("Моноциты", "%"),
    item("Моноциты абсолютные", "×10⁹/л"), item("Эозинофилы", "%"),
    item("Эозинофилы абсолютные", "×10⁹/л"), item("Базофилы", "%"),
    item("Базофилы абсолютные", "×10⁹/л"), item("Тромбоциты (PLT)", "×10⁹/л"),
    item("MPV — средний объём тромбоцита", "фл"), item("PCT — тромбокрит", "%"),
    item("PDW — ширина распределения тромбоцитов", "фл"), item("СОЭ (ESR)", "мм/ч"),
  ]),
  panel("urinalysis", "ОАМ (общий анализ мочи)", [
    item("Цвет", "качественно"), item("Прозрачность", "качественно"),
    item("Относительная плотность", "безразмерная"), item("pH", "ед. pH"),
    item("Белок", "г/л"), item("Глюкоза", "ммоль/л"), item("Кетоновые тела", "ммоль/л"),
    item("Билирубин", "качественно"), item("Уробилиноген", "мкмоль/л"),
    item("Нитриты", "качественно"), item("Эритроциты", "в п/зр"),
    item("Лейкоциты", "в п/зр"), item("Плоский эпителий", "в п/зр"),
    item("Цилиндры", "в п/зр"), item("Бактерии", "качественно"),
  ]),
  panel("glucose", "Глюкоза крови", [item("Глюкоза", "ммоль/л")]),
  panel("ferritin", "Ферритин", [item("Ферритин", "мкг/л")]),
  panel("iron-studies", "Обмен железа", [
    item("Железо сывороточное", "мкмоль/л"), item("ОЖСС", "мкмоль/л"),
    item("ЛЖСС", "мкмоль/л"), item("Трансферрин", "г/л"),
    item("Насыщение трансферрина железом", "%"), item("Ферритин", "мкг/л"),
  ]),
  panel("lipid-profile", "Липидный профиль", [
    item("Холестерин общий", "ммоль/л"), item("ЛПВП (HDL)", "ммоль/л"),
    item("ЛПНП (LDL)", "ммоль/л"), item("ЛПОНП (VLDL)", "ммоль/л"),
    item("Триглицериды", "ммоль/л"), item("Индекс атерогенности", "безразмерный"),
  ]),
  panel("blood-chemistry", "Биохимия крови", [
    item("АЛТ", "Ед/л"), item("АСТ", "Ед/л"), item("Билирубин общий", "мкмоль/л"),
    item("Билирубин прямой", "мкмоль/л"), item("Билирубин непрямой", "мкмоль/л"),
    item("Общий белок", "г/л"), item("Альбумин", "г/л"), item("Креатинин", "мкмоль/л"),
    item("Мочевина", "ммоль/л"), item("Мочевая кислота", "мкмоль/л"),
    item("Щелочная фосфатаза", "Ед/л"), item("ГГТ", "Ед/л"),
    item("ЛДГ", "Ед/л"), item("Калий", "ммоль/л"), item("Натрий", "ммоль/л"),
    item("Кальций общий", "ммоль/л"), item("Магний", "ммоль/л"),
  ]),
  panel("thyroid-panel", "Щитовидная железа", [
    item("ТТГ", "мМЕ/л"), item("Т4 свободный", "пмоль/л"),
    item("Т3 свободный", "пмоль/л"), item("АТ-ТПО", "МЕ/мл"),
  ]),
  panel("tsh", "ТТГ", [item("ТТГ", "мМЕ/л")]),
  panel("fsh", "ФСГ", [item("ФСГ", "МЕ/л")]),
  panel("lh", "ЛГ", [item("ЛГ", "МЕ/л")]),
  panel("estradiol", "Эстрадиол (E2)", [item("Эстрадиол", "пмоль/л")]),
  panel("progesterone", "Прогестерон", [item("Прогестерон", "нмоль/л")]),
  panel("prolactin", "Пролактин", [item("Пролактин", "мМЕ/л")]),
  panel("amh", "АМГ", [item("АМГ", "нг/мл")]),
  panel("vitamin-d", "Витамин D (25-OH)", [item("25-OH витамин D", "нг/мл")]),
  panel("b12", "Витамин B12", [item("Витамин B12", "пг/мл")]),
  panel("hba1c", "HbA1c", [item("Гликированный гемоглобин (HbA1c)", "%")]),
  panel("coagulation", "Коагулограмма", [
    item("МНО (INR)", "безразмерное"), item("ПВ", "с"), item("ПТИ", "%"),
    item("АЧТВ", "с"), item("Фибриноген", "г/л"), item("Тромбиновое время", "с"),
  ]),
  panel("d-dimer", "D-димер", [item("D-димер", "нг/мл FEU")]),
  panel("homocysteine", "Гомоцистеин", [item("Гомоцистеин", "мкмоль/л")]),
  panel("psa", "ПСА", [item("ПСА общий", "нг/мл"), item("ПСА свободный", "нг/мл"), item("Свободный ПСА / общий ПСА", "%")]),
  panel("rubella", "Краснуха IgG", [item("Краснуха IgG", "МЕ/мл")]),
  panel("toxoplasmosis", "Токсоплазмоз IgG/IgM", [item("Toxoplasma gondii IgG", "МЕ/мл"), item("Toxoplasma gondii IgM", "коэффициент / индекс")]),
  panel("ana", "АНА", [item("АНА — титр", "титр"), item("АНА — интенсивность", "индекс")]),
  panel("anti-ccp", "АЦЦП (anti-CCP)", [item("АЦЦП", "Ед/мл")]),
  panel("rf", "Ревматоидный фактор", [item("Ревматоидный фактор", "МЕ/мл")]),
  panel("testosterone", "Тестостерон общий", [item("Тестостерон общий", "нмоль/л")]),
  panel("hiv", "ВИЧ (Anti-HIV 1/2)", [item("Anti-HIV 1/2", "качественно / индекс")]),
  panel("hepatitis", "Гепатиты B и C", [
    item("HBsAg", "качественно / индекс"), item("Anti-HBc total", "качественно / индекс"),
    item("Anti-HCV", "качественно / индекс"),
  ]),
  panel("pap", "ПАП-тест", [item("Цитологическое заключение", "категория Bethesda")]),
  panel("hpv", "ВПЧ высокого риска", [item("ВПЧ — генотип", "качественно"), item("ВПЧ — вирусная нагрузка", "копий/10⁵ клеток")]),
  panel("sti", "ПЦР/NAAT на ИППП", [item("Возбудитель / мишень", "обнаружено / не обнаружено")]),
  panel("smear", "Микроскопия мазка", [
    item("Лейкоциты", "в п/зр"), item("Эпителий", "в п/зр"),
    item("Флора", "описательно"), item("Дрожжеподобные грибы", "обнаружено / не обнаружено"),
  ]),
  panel("semen", "Спермограмма", [
    item("Объём эякулята", "мл"), item("Концентрация сперматозоидов", "млн/мл"),
    item("Общее количество сперматозоидов", "млн"), item("Общая подвижность", "%"),
    item("Прогрессивная подвижность", "%"), item("Морфология нормальных форм", "%"),
    item("Жизнеспособность", "%"), item("pH", "ед. pH"), item("Лейкоциты", "млн/мл"),
  ]),
];

export function getLabPanelPreset(name: string): LabPanelPreset | undefined {
  const normalized = name.trim().toLocaleLowerCase("ru");
  return LAB_PANEL_PRESETS.find(entry => entry.name.toLocaleLowerCase("ru") === normalized);
}
