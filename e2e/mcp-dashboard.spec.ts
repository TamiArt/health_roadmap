import { test, expect } from "@playwright/test";
import { dashboardHtml } from "../server/mcp/dashboard-ui.mjs";

test("chat dashboard renders synchronized data, pages and switches profiles through MCP Apps bridge", async ({ page }) => {
  await page.setContent("<iframe title='Dashboard' style='width:100%;height:900px'></iframe>");
  await page.evaluate(html => {
    const frame = document.querySelector("iframe")!;
    const summary = { revision: 12, updatedAt: "2026-12-30T12:00:00Z", profiles: [
      { id:"adult", name:"Взрослый профиль", collections:[
        { id:"labResultEntries", label:"Результаты анализов", group:"Анализы", count:2 },
        { id:"currentTracking", label:"Текущие наблюдения", group:"Наблюдения", count:0 },
      ] },
      { id:"child", name:"Ребёнок", collections:[{ id:"ultrasoundRecords", label:"УЗИ", group:"Обследования", count:1 }] },
    ] };
    window.addEventListener("message", event => {
      if (event.source !== frame.contentWindow) return;
      const msg = event.data;
      const reply = (result: unknown) => frame.contentWindow!.postMessage({ jsonrpc:"2.0", id:msg.id, result }, "*");
      if (msg.method === "ui/initialize") reply({ protocolVersion:"2026-01-26", hostInfo:{ name:"test", version:"1" }, hostCapabilities:{},
        hostContext:{ theme:"light", availableDisplayModes:["inline","fullscreen"], containerDimensions:{ maxWidth:900, maxHeight:900 } } });
      if (msg.method === "ui/request-display-mode") reply({ mode:msg.params.mode });
      if (msg.method === "ui/notifications/initialized") frame.contentWindow!.postMessage({
        jsonrpc:"2.0", method:"ui/notifications/tool-result", params:{ structuredContent:summary },
      }, "*");
      if (msg.method === "tools/call") {
        if (msg.params.name === "get_health_dashboard") { reply({ structuredContent:summary }); return; }
        const a = msg.params.arguments;
        const record = a.profile === "child" ? { type:"УЗИ", result:"Пример заключения" } :
          a.collection === "currentTracking" ? null : a.offset === 0 ? { testName:"Ферритин", value:36.9, unit:"нг/мл", notes:"<img src=x onerror=alert(1)>" } : { testName:"АМГ", value:0.8, unit:"нг/мл" };
        reply({ content:[{ type:"text", text:JSON.stringify({ revision:12, records:record ? [record] : [], nextOffset:a.collection === "labResultEntries" && a.offset === 0 ? 1 : null }) }] });
      }
    });
    frame.srcdoc = html;
  }, dashboardHtml);
  const widget = page.frameLocator("iframe");
  await expect(widget.getByText("Ферритин", { exact:true })).toBeVisible();
  await expect(widget.getByRole("button", { name:"Развернуть" })).toBeVisible();
  await widget.getByRole("button", { name:"Развернуть" }).click();
  await expect(widget.getByText("<img src=x onerror=alert(1)>", { exact:true })).toBeVisible();
  await expect(widget.locator("img")).toHaveCount(0);
  await widget.getByRole("button", { name:"Далее" }).click();
  await expect(widget.getByText("АМГ", { exact:true })).toBeVisible();
  await widget.getByRole("button", { name:"Назад" }).click();
  await expect(widget.getByText("Ферритин", { exact:true })).toBeVisible();
  await widget.getByRole("button", { name:"Текущие наблюдения · 0" }).click();
  await expect(widget.getByRole("status")).toHaveText("Нет синхронизированных записей");
  await widget.getByLabel("Профиль").selectOption("child");
  await expect(widget.getByText("Пример заключения")).toBeVisible();
  await expect(widget.getByText("Ферритин", { exact:true })).toHaveCount(0);
});
