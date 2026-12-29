import type { ReactNode } from "react";
import { McpConnectionsPanel } from "./McpConnectionsPanel";

export function SettingsSection({ children, accountId }: { children: ReactNode; accountId: string | null }) {
  return <div className="mx-auto max-w-3xl space-y-4 p-4 sm:p-7">
    <h1 className="text-2xl font-bold">Настройки</h1>
    {children}
    <section aria-label="Подключение ИИ" className="space-y-3 rounded-xl border border-border bg-card p-4">
      <h2 className="font-semibold">Подключение ИИ (MCP)</h2>
      <p className="text-sm text-muted-foreground">MCP позволяет подключённому ИИ читать и добавлять синхронизированные записи с вашего разрешения.</p>
      <McpConnectionsPanel standalone accountId={accountId} key={accountId ?? "guest"} />
    </section>
  </div>;
}
