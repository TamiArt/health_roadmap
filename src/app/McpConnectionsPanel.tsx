import { useEffect, useState } from "react";
import { Link2 } from "lucide-react";

type Connection = { id: string; name: string; scope: string; refresh_expires: number };
type Status = { url: string | null; connections: Connection[] };

export function McpConnectionsPanel({ standalone = false }: { standalone?: boolean }) {
  const [expanded, setExpanded] = useState(standalone);
  const [status, setStatus] = useState<Status>();
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  async function load(revoke?: string) {
    setBusy(true);
    setMessage("");
    try {
      if (revoke) {
        const response = await fetch(`/api/mcp/connections?id=${encodeURIComponent(revoke)}`, { method: "DELETE", credentials: "same-origin" });
        if (!response.ok) throw new Error("Не удалось отозвать доступ.");
      }
      const response = await fetch("/api/mcp/connections", { credentials: "same-origin", cache: "no-store" });
      if (!response.ok) throw new Error("Не удалось загрузить подключения.");
      setStatus(await response.json() as Status);
    } catch (error) { setMessage(error instanceof Error ? error.message : "Ошибка подключения."); }
    finally { setBusy(false); }
  }
  useEffect(() => { if (standalone) void load(); }, [standalone]);
  return <div className="border-t border-border pt-2 text-xs">
    {!standalone && <button type="button" aria-expanded={expanded} onClick={() => { setExpanded(!expanded); if (!expanded) void load(); }}
      className="flex min-h-10 w-full items-center gap-2 text-left font-medium text-foreground">
      <Link2 size={14} /> Подключение ИИ (MCP)
    </button>}
    {expanded && <div className="space-y-2">
      {busy && <p role="status">Загрузка…</p>}
      {message && <p role="status">{message}</p>}
      {status && !status.url && <p>Администратор ещё не настроил публичный HTTPS-адрес MCP.</p>}
      {status?.url && <>
        <label className="block text-muted-foreground">URL MCP
          <input aria-label="URL MCP" readOnly value={status.url} onFocus={event => event.target.select()}
            className="mt-1 w-full rounded border border-border bg-background p-2 text-foreground" />
        </label>
        <button type="button" className="rounded border border-border px-3 py-2" onClick={async () => {
          try { await navigator.clipboard.writeText(status.url!); setMessage("URL скопирован."); }
          catch { setMessage("Выделите и скопируйте URL вручную."); }
        }}>Копировать URL</button>
        <p className="text-muted-foreground">Вставьте адрес в MCP-клиент и подтвердите разрешения через OAuth. ИИ получит доступ к синхронизированным медицинским данным.</p>
        <button type="button" disabled={busy} onClick={() => void load()} className="underline">Обновить подключения</button>
        {status.connections.length === 0 && <p>Нет активных подключений.</p>}
        <ul className="max-h-32 space-y-2 overflow-y-auto">
          {status.connections.map(connection => <li key={connection.id} className="flex items-center justify-between gap-2">
            <span className="min-w-0 break-words">{connection.name}<span className="block text-muted-foreground">{connection.scope.includes("health:write") ? "Чтение и добавление" : "Чтение"}</span></span>
            <button type="button" disabled={busy} className="shrink-0 rounded border border-border px-2 py-2" onClick={() => {
              if (window.confirm("Отозвать доступ этого ИИ к медицинским данным?")) void load(connection.id);
            }}>Отозвать</button>
          </li>)}
        </ul>
      </>}
    </div>}
  </div>;
}
