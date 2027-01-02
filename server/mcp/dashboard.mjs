import { dashboardHtml } from "./dashboard-ui.mjs";

export const DASHBOARD_URI = "ui://life-maps/health-dashboard-v1.html";
const mimeType = "text/html;profile=mcp-app";
const definitions = [
  ["labResultEntries", "Результаты анализов и обследований", "Анализы"],
  ["labMeasurements", "Лабораторные показатели", "Анализы"],
  ["labUploads", "Документы анализов", "Анализы"],
  ["labCustomTests", "Пользовательские анализы", "Анализы"],
  ["gynecologyLabMeasurements", "Гинекология: показатели", "Анализы"],
  ["gynecologyLabUploads", "Гинекология: документы", "Анализы"],
  ["gynecologyLabCustomTests", "Гинекология: свои анализы", "Анализы"],
  ["urologyLabMeasurements", "Урология: показатели", "Анализы"],
  ["urologyLabUploads", "Урология: документы", "Анализы"],
  ["urologyLabCustomTests", "Урология: свои анализы", "Анализы"],
  ["ultrasoundRecords", "УЗИ", "Обследования"],
  ["healthEvents", "Медицинские события", "Обследования"],
  ["illnessHistory", "Краткая история болезни", "Обследования"],
  ["hereditaryConditions", "Наследственные заболевания", "Семейный анамнез"],
  ["healthMonitoring", "Мониторинг здоровья", "Наблюдения"],
  ["currentTracking", "Температура, сахар, лекарства", "Наблюдения"],
  ["vaccineRecords", "Прививки", "Профилактика"],
  ["vaccineStatuses", "Статусы вакцинации", "Профилактика"],
  ["preventiveChecklist", "Профилактический чек-лист", "Профилактика"],
  ["toothData", "Стоматология", "Профилактика"],
  ["calendarEvents", "Медицинский календарь", "Календарь"],
];
export const collections = definitions.map(([id]) => id);
export const adultOnlyCollections = new Set(["currentTracking", "preventiveChecklist"]);
export const dashboardTool = {
  name: "get_health_dashboard", title: "Открыть приложение Life Maps в чате",
  description: "Open the interactive Life Maps health dashboard directly inside the AI conversation (MCP Apps UI). Use this tool whenever the user asks to open/show the app, dashboard, health overview, lab results, or browse health records. The embedded app supports adult/child profile switching, health-section navigation, paginated records and refresh. Counts are stored entries/groups, not diagnoses. Read-only; all data comes from the authorized synchronized account. If the host cannot render MCP Apps, return the structured summary as text.",
  inputSchema: { type: "object", properties: {}, additionalProperties: false },
  outputSchema: { type: "object", properties: {
    revision: { type: ["integer", "null"] }, updatedAt: { type: ["string", "null"] },
    profiles: { type: "array", items: { type: "object", properties: {
      id: { type: "string" }, name: { type: "string" }, collections: { type: "array", items: {
        type: "object", properties: { id: { type: "string" }, label: { type: "string" }, group: { type: "string" }, count: { type: "integer" } },
        required: ["id", "label", "group", "count"], additionalProperties: false,
      } },
    }, required: ["id", "name", "collections"], additionalProperties: false } },
  }, required: ["revision", "updatedAt", "profiles"], additionalProperties: false },
  _meta: { ui: { resourceUri: DASHBOARD_URI }, "openai/outputTemplate": DASHBOARD_URI,
    "openai/toolInvocation/invoking": "Загружаю дашборд здоровья", "openai/toolInvocation/invoked": "Дашборд здоровья готов" },
};

export function healthDashboard(current, records, recordKey) {
  const profiles = [{ id: "adult", name: "Взрослый профиль" }, ...(records.children ?? []).map(({ id, name }) => ({ id, name }))];
  return { revision: current.revision, updatedAt: current.updatedAt, profiles: profiles.map(profile => ({
    ...profile, collections: definitions.filter(([id]) => profile.id === "adult" || !adultOnlyCollections.has(id))
      .map(([id, label, group]) => {
        const value = records[recordKey(records, profile.id, id)] ?? [];
        return { id, label, group, count: Array.isArray(value) ? value.length : Object.keys(value).length };
      }),
  })) };
}

export const dashboardResource = { uri: DASHBOARD_URI, name: "Приложение Life Maps — дашборд здоровья",
  description: "Встраиваемый интерактивный интерфейс медицинских данных в чате ИИ.", mimeType };
export function readDashboardResource(uri) {
  if (uri !== DASHBOARD_URI) return null;
  return { contents: [{ ...dashboardResource, text: dashboardHtml,
    _meta: { ui: { csp: { connectDomains: [], resourceDomains: [] }, prefersBorder: true } } }] };
}
