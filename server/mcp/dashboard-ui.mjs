// Static HTML resource. All account values arrive over the host bridge,
// never in this resource, URL, localStorage or external network requests.
function mountDashboard() {
  const el = (tag, content) => { const node = document.createElement(tag); if (content !== undefined) node.textContent = String(content); return node; };
  const byId = id => document.getElementById(id);
  const status = byId("status"), sections = byId("sections"), profileSelect = byId("profile"), rows = byId("records");
  let summary, selected, currentProfile, offset = 0, nextOffset = null, serial = 0, requestId = 0;
  let pending = new Map(), ready = false, queuedResult, history = [], hostContext = {};
  function send(method, params, id) {
    window.parent.postMessage({ jsonrpc: "2.0", method, params, ...(id === undefined ? {} : { id }) }, "*");
  }
  function rpc(method, params) {
    return new Promise((resolve, reject) => {
      const id = ++requestId;
      const timer = setTimeout(() => { pending.delete(id); reject(new Error("Таймаут")); }, 20000);
      pending.set(id, { resolve, reject, timer }); send(method, params, id);
    });
  }
  function unpack(result) {
    if (result?.isError) throw new Error("Не удалось загрузить данные.");
    if (result?.structuredContent) return result.structuredContent;
    const content = result?.content?.find(item => item.type === "text");
    return content ? JSON.parse(content.text) : null;
  }
  const label = key => ({ date:"Дата", time:"Время", name:"Название", testName:"Исследование", value:"Значение", unit:"Единица",
    referenceRange:"Референс", notes:"Примечания", description:"Описание", result:"Заключение", title:"Название", type:"Тип",
    kind:"Категория", facility:"Учреждение", doctorSurname:"Врач", temperature:"Температура, °C", glucose:"Глюкоза", medication:"Лекарство",
    dose:"Доза", indicators:"Показатели", documents:"Документы", document:"Документ", attachments:"Вложения", measurements:"Измерения",
    key:"Группа", bytesOmitted:"Файл не загружен", mimeType:"Формат", details:"Подробности" })[key] || key;
  const hidden = new Set(["id","testId","_version","_updatedAt","base64","blob"]);
  function showValue(value) {
    if (value === null || value === undefined || value === "") return el("span","—");
    if (typeof value === "boolean") return el("span", value ? "Да" : "Нет");
    if (typeof value !== "object") return el("span", value);
    const list = el("div"); list.className = "nested";
    if (Array.isArray(value)) {
      if (!value.length) list.append(el("span","Нет записей"));
      for (const item of value) { const child = el("div"); child.className = "item"; child.append(showValue(item)); list.append(child); }
    } else {
      for (const [key, item] of Object.entries(value)) {
        if (hidden.has(key)) continue;
        const line = el("div"); line.className = "field";
        line.append(el("strong", label(key)), showValue(item)); list.append(line);
      }
    }
    return list;
  }
  function applyHostContext(context = {}) {
    hostContext = context;
    const theme = context.theme === "dark" ? "dark" : context.theme === "light" ? "light" : null;
    if (theme) document.documentElement.style.colorScheme = theme;
    const dimensions = context.containerDimensions;
    if (dimensions?.maxHeight) document.documentElement.style.maxHeight = dimensions.maxHeight + "px";
    if (dimensions?.height) document.documentElement.style.height = dimensions.height + "px";
    if (dimensions?.width) document.documentElement.style.width = dimensions.width + "px";
    if (dimensions?.maxWidth) document.documentElement.style.maxWidth = dimensions.maxWidth + "px";
  }
  function updateControls() {
    byId("prev").disabled = history.length === 0;
    byId("next").disabled = nextOffset === null;
    byId("page").textContent = offset > 0 ? "С позиции " + (offset + 1) : "Первая страница";
  }
  async function load(next = 0) {
    if (!summary || !selected || !ready) return;
    const version = ++serial;
    offset = next; nextOffset = null; rows.replaceChildren(); status.textContent = "Загрузка…"; updateControls();
    try {
      const result = unpack(await rpc("tools/call", { name: "list_health_records", arguments: { profile: currentProfile.id, collection: selected.id, offset } }));
      if (version !== serial) return;
      if (!result || !Array.isArray(result.records)) throw new Error("Нет данных");
      nextOffset = result.nextOffset;
      if (result.revision !== summary.revision) status.textContent = "Данные изменились после открытия. Нажмите «Обновить сводку».";
      else status.textContent = result.records.length ? "Показано " + result.records.length + " записей / групп" : "Нет синхронизированных записей";
      for (const record of result.records) { const a = el("article"); a.append(showValue(record)); rows.append(a); }
      updateControls();
    } catch { if (version === serial) status.textContent = "Не удалось загрузить. Проверьте подключение и повторите."; }
  }
  function choose(section) {
    selected = section; history = []; byId("category").textContent = section.label;
    for (const button of sections.querySelectorAll("button")) button.setAttribute("aria-pressed", String(button.dataset.id === section.id));
    load(0);
  }
  function selectProfile() {
    currentProfile = summary.profiles.find(p => p.id === profileSelect.value) || summary.profiles[0];
    const counts = currentProfile.collections; sections.replaceChildren();
    byId("counts").textContent = counts.filter(c => c.count > 0).length + " из " + counts.length + " разделов с данными";
    let group;
    for (const c of counts) {
      if (group !== c.group) { group = c.group; sections.append(el("h3", group)); }
      const button = el("button", c.label + " · " + c.count); button.dataset.id = c.id;
      button.addEventListener("click", () => choose(c)); sections.append(button);
    }
    choose(counts.find(c => c.count > 0) || counts[0]);
  }
  function updateSummary(result) {
    try {
      const data = unpack(result);
      if (!data || !Array.isArray(data.profiles) || !data.profiles.length) return;
      summary = data; const former = profileSelect.value; profileSelect.replaceChildren();
      for (const p of data.profiles) { const option = el("option", p.name); option.value = p.id; profileSelect.append(option); }
      if (data.profiles.some(p => p.id === former)) profileSelect.value = former;
      byId("revision").textContent = data.revision === null ? "Нет синхронизированных данных" :
        "Ревизия " + data.revision + (data.updatedAt ? " · " + new Date(data.updatedAt).toLocaleString("ru-RU") : "");
      byId("panel").hidden = false; selectProfile();
    } catch { status.textContent = "Не удалось открыть сводку."; }
  }
  window.addEventListener("message", event => {
    if (event.source !== window.parent || event.data?.jsonrpc !== "2.0") return;
    const m = event.data;
    if (typeof m.id === "number" && pending.has(m.id)) {
      const p = pending.get(m.id); pending.delete(m.id); clearTimeout(p.timer);
      if (m.error) p.reject(m.error); else p.resolve(m.result);
    } else if (m.method === "ui/notifications/tool-result") {
      if (ready) updateSummary(m.params); else queuedResult = m.params;
    } else if (m.method === "ui/notifications/host-context-changed") {
      applyHostContext(m.params ?? {});
    } else if (m.method === "ui/notifications/tool-input") {
      status.textContent = "Обновляю данные дашборда…";
    }
  });
  profileSelect.addEventListener("change", selectProfile);
  byId("prev").addEventListener("click", () => { if (history.length) load(history.pop()); });
  byId("next").addEventListener("click", () => { if (nextOffset !== null) { history.push(offset); load(nextOffset); } });
  byId("retry").addEventListener("click", () => load(offset));
  byId("refresh").addEventListener("click", async () => {
    status.textContent = "Обновляю сводку…";
    try { updateSummary(await rpc("tools/call", { name:"get_health_dashboard", arguments:{} })); }
    catch { status.textContent = "Не удалось обновить сводку."; }
  });
  byId("expand").addEventListener("click", async () => {
    if (!hostContext.availableDisplayModes?.includes("fullscreen")) return;
    try { await rpc("ui/request-display-mode", { mode: "fullscreen" }); }
    catch { status.textContent = "Полноэкранный режим недоступен в этом чате."; }
  });
  rpc("ui/initialize", { appInfo: { name:"life-maps-health-dashboard", version:"1.1.0" },
    appCapabilities:{ availableDisplayModes:["inline","fullscreen"] }, protocolVersion:"2026-01-26" })
    .then(result => {
      ready = true;
      applyHostContext(result?.hostContext ?? {});
      byId("expand").hidden = !hostContext.availableDisplayModes?.includes("fullscreen");
      send("ui/notifications/initialized", {});
      if (queuedResult) updateSummary(queuedResult);
    })
    .catch(() => { status.textContent = "Интерфейс MCP Apps недоступен. Запросите данные текстом в чате."; });
}
export const dashboardHtml = `<!doctype html><html lang="ru"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Здоровье — Life Maps</title><style>
:root{color-scheme:light dark;font:14px system-ui;--border:rgba(127,127,127,.32)}*{box-sizing:border-box}body{margin:0;padding:16px;color:CanvasText;background:Canvas}h1{font-size:22px;margin:0 0 8px}h2{font-size:17px;margin:0 0 8px}h3{font-size:12px;margin:12px 0 4px;opacity:.8}button,select{font:inherit;border:1px solid var(--border);border-radius:8px;background:Canvas;color:CanvasText;padding:8px;cursor:pointer}button:disabled{opacity:.45;cursor:default}button[aria-pressed=true]{background:#29615d;color:white}button:focus-visible,select:focus-visible{outline:2px solid #299b95}.bar{display:flex;gap:8px;align-items:center;flex-wrap:wrap;margin:12px 0}.revision{font-size:12px;opacity:.75}.layout{display:grid;grid-template-columns:minmax(140px,220px) minmax(0,1fr);gap:12px}nav{max-height:500px;overflow:auto}nav button{display:block;width:100%;text-align:left;margin:4px 0}.records{display:grid;gap:8px;max-height:480px;overflow:auto}article{border:1px solid var(--border);border-radius:10px;padding:10px;overflow-wrap:anywhere}.field{display:grid;grid-template-columns:minmax(72px,auto) minmax(0,1fr);gap:8px;margin:4px 0;align-items:start}.field strong{font-size:12px;opacity:.75}.nested{min-width:0}.item{border-left:2px solid var(--border);padding-left:8px;margin:5px 0}.controls{display:flex;align-items:center;gap:8px;flex-wrap:wrap;margin-top:8px}#status{min-height:22px;opacity:.85}#counts{font-weight:600}@media(max-width:520px){.layout{grid-template-columns:1fr}nav{max-height:180px}.field{grid-template-columns:1fr;gap:2px}}
</style></head><body><h1>Дашборд здоровья</h1><div id="revision" class="revision">Синхронизированные данные Life Maps</div><div id="panel" hidden><div class="bar"><label for="profile">Профиль</label><select id="profile"></select><button id="refresh">Обновить сводку</button><button id="expand" hidden>Развернуть</button></div><p id="counts"></p><div class="layout"><nav id="sections" aria-label="Разделы здоровья"></nav><main><h2 id="category"></h2><div id="records" class="records"></div><div class="controls"><button id="prev" disabled>Назад</button><span id="page"></span><button id="next" disabled>Далее</button><button id="retry">Повторить</button></div></main></div></div><p id="status" role="status">Ожидаем данные приложения…</p><script>(${mountDashboard.toString()})();</script></body></html>`;
