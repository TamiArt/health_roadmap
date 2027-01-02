import { useEffect, useState } from "react";
import { Link2 } from "lucide-react";
import { discoverMcpUrl, selectMcpEndpoints } from "./mcpPublicUrl";

type Connection = { id: string; name: string; scope: string; refresh_expires: number };
type Status = { url: string | null; frontendUrl?: string | null; fallbackUrl?: string | null; connections?: Connection[] };

export function McpConnectionsPanel({ standalone = false, accountId }: { standalone?: boolean; accountId: string | null }) {
  const [expanded, setExpanded] = useState(standalone);
  const [status, setStatus] = useState<Status>();
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  async function load(revoke?: string) {
    setBusy(true);
    setMessage("");
    try {
      if (!accountId) {
        setStatus({ url: await discoverMcpUrl() });
        return;
      }
      if (revoke) {
        const response = await fetch(`/api/mcp/connections?id=${encodeURIComponent(revoke)}`, { method: "DELETE", credentials: "same-origin" });
        if (!response.ok) throw new Error("Не удалось отозвать доступ.");
      }
      const response = await fetch("/api/mcp/connections", { credentials: "same-origin", cache: "no-store" });
      if (!response.ok) throw new Error(response.status === 401 ? "Сессия завершена. Войдите снова для управления подключениями." : "Не удалось загрузить подключения.");
      const next = await response.json() as Status;
      setStatus({ ...next, ...selectMcpEndpoints(next) });
    } catch (error) {
      // Never retain private connections after an expired session or a failed read.
      setStatus(undefined);
      setMessage(error instanceof Error ? error.message : "Ошибка подключения.");
      if (accountId) {
        try { setStatus({ url: await discoverMcpUrl() }); }
        catch { /* Retain the original status message. */ }
      }
    } finally { setBusy(false); }
  }
  useEffect(() => { if (standalone) void load(); }, [standalone, accountId]);
  return <div className={standalone ? "text-sm" : "border-t border-border pt-2 text-xs"}>
    {!standalone && <button type="button" aria-expanded={expanded} onClick={() => { setExpanded(!expanded); if (!expanded) void load(); }}
      className="flex min-h-10 w-full items-center gap-2 text-left font-medium text-foreground">
      <Link2 size={14} /> Подключение ИИ (MCP)
    </button>}
    {expanded && <div className="space-y-3">
      {busy && <p role="status">Загрузка…</p>}
      {message && <p role="status">{message}</p>}
      {status && !status.url && <p>Публичный HTTPS-адрес MCP не настроен.</p>}
      {status?.url && <>
        <label className="block text-muted-foreground">URL MCP
          <input aria-label="URL MCP" readOnly value={status.url} onFocus={event => event.target.select()}
            className="mt-1 min-h-10 w-full rounded-lg border border-border bg-background p-2 text-foreground" />
        </label>
        <button type="button" className="min-h-10 rounded-lg bg-primary px-4 py-2 font-medium text-primary-foreground" onClick={async () => {
          try { await navigator.clipboard.writeText(status.url!); setMessage("URL скопирован."); }
          catch { setMessage("Выделите и скопируйте URL вручную."); }
        }}>Копировать URL</button>
        <p className="text-muted-foreground">В MCP-клиенте выберите URL сервера (Streamable HTTP), авторизацию OAuth и вставьте адрес. Войдите с почтой и паролем Life Maps и подтвердите доступ. Токен вручную не нужен. Используйте адрес с /mcp, а не адрес главной страницы сайта.</p>
        <p className="rounded-lg border border-border bg-muted/40 p-3 text-foreground">Чтобы открыть интерфейс прямо в ChatGPT, после подключения напишите в чате: <strong>«Открой приложение Life Maps»</strong> или <strong>«Покажи мой дашборд здоровья»</strong>. Дашборд появится в сообщении, если подключённый MCP-клиент поддерживает MCP Apps.</p>
        {status.fallbackUrl && <p className="text-muted-foreground">Резервный адрес MCP (прямое подключение к серверу): <a className="underline break-all" href={status.fallbackUrl}>{status.fallbackUrl}</a>. <button type="button" className="underline" onClick={async () => {
          try { await navigator.clipboard.writeText(status.fallbackUrl!); setMessage("Резервный URL скопирован."); }
          catch { setMessage("Скопируйте резервный URL вручную."); }
        }}>Копировать резервный URL</button></p>}
        {!accountId && <p className="text-muted-foreground">Для управления подключениями войдите в аккаунт Life Maps.</p>}
        {accountId && status.connections && <>
          {status.connections.length === 0 && <p>Нет активных подключений.</p>}
          <ul className="max-h-40 space-y-2 overflow-y-auto">
            {status.connections.map(connection => <li key={connection.id} className="flex items-center justify-between gap-2">
              <span className="min-w-0 break-words">{connection.name}<span className="block text-muted-foreground">{connection.scope.includes("health:write") ? "Чтение и добавление" : "Чтение"}</span></span>
              <button type="button" disabled={busy} className="shrink-0 rounded border border-border px-2 py-2" onClick={() => {
                if (window.confirm("Отозвать доступ этого ИИ к медицинским данным?")) void load(connection.id);
              }}>Отозвать</button>
            </li>)}
          </ul>
        </>}
      </>}
      <button type="button" disabled={busy} onClick={() => void load()} className="underline">{accountId ? "Обновить подключения" : "Обновить адрес"}</button>
    </div>}
  </div>;
}
