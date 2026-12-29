import { useEffect, useState } from "react";
import { McpConnectionsPanel } from "./McpConnectionsPanel";

export function SettingsSection({ active }: { active: boolean }) {
  const [status, setStatus] = useState<"loading" | "guest" | "signed-in" | "offline">("loading");
  useEffect(() => {
    if (!active) return;
    let current = true;
    const refresh = () => {
      fetch("/api/auth/me", { credentials: "same-origin", cache: "no-store" })
        .then(async response => { if (!response.ok) throw new Error(); return response.json() as Promise<{ user: unknown }>; })
        .then(data => { if (current) setStatus(data.user ? "signed-in" : "guest"); })
        .catch(() => { if (current) setStatus("offline"); });
    };
    refresh();
    window.addEventListener("focus", refresh);
    window.addEventListener("life-maps:storage-scope", refresh);
    return () => { current = false; window.removeEventListener("focus", refresh); window.removeEventListener("life-maps:storage-scope", refresh); };
  }, [active]);
  return <div className="mx-auto max-w-3xl space-y-4 p-4 sm:p-7">
    <h1 className="text-2xl font-bold">Настройки</h1>
    <section className="space-y-3 rounded-xl border border-border bg-card p-4">
      <h2 className="font-semibold">Подключение ИИ</h2>
      <p className="text-sm text-muted-foreground">MCP позволяет подключённому ИИ читать и добавлять синхронизированные записи с вашего разрешения.</p>
      {status === "loading" && <p role="status" className="text-sm">Проверка аккаунта…</p>}
      {status === "offline" && <p role="status" className="text-sm">Сервер недоступен. Локальные данные не передаются.</p>}
      {status === "guest" && <p className="text-sm">Войдите в аккаунт через панель управления данными в верхней части страницы, затем снова откройте настройки.</p>}
      {status === "signed-in" && <McpConnectionsPanel standalone />}
    </section>
  </div>;
}
