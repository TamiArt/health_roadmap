import { clearStorageWorkspace, exportBackup, getStorageScope, isStorageScopeCurrent, importBackup, readSyncMetadata, setStorageScope, writeSyncMetadata, type BackupPayload } from "./storage";
import { backupsEqual, isPristineBackup, mergeBackups } from "./syncMerge";
export type SyncStatus = "syncing" | "synced" | "offline" | "conflict" | "error";
export type SyncView = { status: SyncStatus; updatedAt: string | null; pending: boolean; detail: string };
type Meta = { accountId: string; revision: number | null; updatedAt: string | null; base: BackupPayload | null; pending: boolean; conflicts?: string[]; conflictLocal?: BackupPayload; conflictRemote?: BackupPayload; operationId?: string };
type Remote = { payload: BackupPayload | null; revision: number | null; updatedAt: string | null };
const key = (id: string) => `sync:${id}`;
async function errorFor(response: Response): Promise<Error & { status: number }> {
  let message = `Ошибка синхронизации (${response.status}).`;
  try { const body = await response.json() as { error?: unknown }; if (typeof body.error === "string") message = body.error; } catch {}
  return Object.assign(new Error(message), { status: response.status });
}
async function syncStatus(): Promise<{ revision: number | null; updatedAt: string | null }> {
  const response = await fetch("/api/sync/status", { credentials: "same-origin", cache: "no-store" });
  if (!response.ok) throw await errorFor(response);
  return await response.json() as { revision: number | null; updatedAt: string | null };
}
async function pull(): Promise<Remote> {
  const response = await fetch("/api/data", { credentials: "same-origin", cache: "no-store" });
  if (!response.ok) throw await errorFor(response);
  return await response.json() as Remote;
}
async function push(payload: BackupPayload, revision: number | null, operationId: string): Promise<number> {
  const response = await fetch("/api/data", { method: "PUT", credentials: "same-origin",
    headers: { "Content-Type": "application/json" }, body: JSON.stringify({ payload, expectedRevision: revision, operationId }) });
  if (!response.ok) throw await errorFor(response);
  return (await response.json() as { revision: number }).revision;
}
async function local(): Promise<BackupPayload> {
  return JSON.parse(await (await exportBackup()).text()) as BackupPayload;
}
async function restore(payload: BackupPayload): Promise<void> {
  await importBackup(new File([JSON.stringify(payload)], "account-sync.json", { type: "application/json" }));
}
export async function activateAccountWorkspace(accountId: string, claimGuest = false): Promise<{ guestDataMoved: boolean; conflicts: string[] }> {
  const previousScope = getStorageScope();
  if (previousScope === accountId) { setStorageScope(accountId); return { guestDataMoved: false, conflicts: [] }; }
  const guestPayload = claimGuest && previousScope === "guest" ? await local() : null;
  setStorageScope(accountId);
  if (!guestPayload || isPristineBackup(guestPayload)) return { guestDataMoved: false, conflicts: [] };
  const accountPayload = await local();
  if (isPristineBackup(accountPayload)) {
    await restore(guestPayload);
    await clearStorageWorkspace("guest");
    return { guestDataMoved: true, conflicts: [] };
  }
  const combined = mergeBackups(null, accountPayload, guestPayload);
  if (combined.conflicts.length) return { guestDataMoved: false, conflicts: combined.conflicts };
  await restore(combined.payload);
  await clearStorageWorkspace("guest");
  return { guestDataMoved: true, conflicts: [] };
}

export function startAccountSync(accountId: string, notify: (state: SyncView) => void, onUnauthorized?: () => void) {
  let stopped = false, running = false, queued = false, retryDelay = 2000;
  let blocked = false, retryAt = 0, dirty = true;
  let lastView: SyncView | undefined;
  let debounce: ReturnType<typeof setTimeout> | undefined, retry: ReturnType<typeof setTimeout> | undefined;
  let poll: ReturnType<typeof setInterval> | undefined;
  const channel = typeof BroadcastChannel !== "undefined" ? new BroadcastChannel("life-maps:records") : undefined;
  const ensureActive = () => {
    if (stopped || !isStorageScopeCurrent(accountId)) throw new Error("Локальное пространство аккаунта изменилось; синхронизация остановлена.");
  };
  const emit = (status: SyncStatus, pending: boolean, detail: string, updatedAt: string | null = null) => {
    const next = { status, pending, detail, updatedAt };
    if (lastView && Object.keys(next).every(k => next[k as keyof SyncView] === lastView![k as keyof SyncView])) return;
    lastView = next;
    notify(next);
  };
  const clearRetry = () => {
    if (retry) clearTimeout(retry);
    retry = undefined;
    retryAt = 0;
  };
  const deferRetry = () => {
    clearRetry();
    retryAt = Date.now() + retryDelay;
    retry = setTimeout(() => { retry = undefined; retryAt = 0; void run(); }, retryDelay);
    retryDelay = Math.min(retryDelay * 2, 60000);
  };
  const savePending = async () => {
    const old = await readSyncMetadata<Meta>(key(accountId));
    await writeSyncMetadata(key(accountId), { accountId, revision: old?.revision ?? null,
      updatedAt: old?.updatedAt ?? null, base: old?.base ?? null, pending: true, conflicts: old?.conflicts, conflictLocal: old?.conflictLocal, conflictRemote: old?.conflictRemote, operationId: old?.operationId } satisfies Meta);
  };
  const schedule = () => {
    if (blocked || retryAt > Date.now()) return;
    if (debounce) clearTimeout(debounce);
    debounce = setTimeout(() => { debounce = undefined; void run(); }, 600);
  };
  const run = async () => {
    if (stopped || blocked || retryAt > Date.now() || !isStorageScopeCurrent(accountId)) return;
    if (running) { queued = true; return; }
    if (!navigator.onLine) { await savePending(); emit("offline", true, "Нет интернета. Изменения сохранены в очереди."); return; }
    running = true;
    let localValidationFailed = false;
    try {
      let meta = await readSyncMetadata<Meta>(key(accountId));
      ensureActive();
      if (meta?.accountId !== accountId) meta = undefined;
      const remoteStatus = await syncStatus();
      ensureActive();
      // Idle polls only read the revision. Never re-encode all attachments
      // or show a loading state unless there is actual work to do.
      if (channel && !dirty && meta?.base && !meta.pending && meta.revision === remoteStatus.revision) {
        retryDelay = 2000; clearRetry();
        emit("synced", false, "Все изменения синхронизированы.", remoteStatus.updatedAt ?? meta.updatedAt);
        return;
      }
      dirty = false;
      let localData: BackupPayload;
      try { localData = await local(); } catch (error) { localValidationFailed = true; throw error; }
      ensureActive();
      if (meta?.base && !meta.pending && meta.revision === remoteStatus.revision && backupsEqual(localData, meta.base)) {
        retryDelay = 2000; clearRetry();
        emit("synced", false, "Все изменения синхронизированы.", remoteStatus.updatedAt ?? meta.updatedAt);
        return;
      }
      emit("syncing", true, "Синхронизация с аккаунтом…");
      let remote = await pull(), result: BackupPayload;
      ensureActive();
      if (dirty) { queued = true; return; }
      if (!remote.payload) result = localData;
      else if (!meta?.base && isPristineBackup(localData)) {
        ensureActive();
        await restore(remote.payload); result = remote.payload;
      } else {
        const combined = mergeBackups(meta?.base ?? null, localData, remote.payload);
        if (combined.conflicts.length) {
          await writeSyncMetadata(key(accountId), { accountId, revision: remote.revision,
            updatedAt: remote.updatedAt, base: meta?.base ?? null, pending: true,
            conflicts: combined.conflicts.slice(0, 30), conflictLocal: localData, conflictRemote: remote.payload } satisfies Meta);
          blocked = true;
          emit("conflict", true, `Конфликт одновременных изменений: ${combined.conflicts.slice(0, 3).join(", ")}. Данные не перезаписаны.`, remote.updatedAt);
          return;
        }
        result = combined.payload;
      }
      if (remote.payload && !backupsEqual(result, localData)) {
        ensureActive();
        await restore(result);
        localData = result;
      }
      let revision = remote.revision;
      if (!remote.payload || !backupsEqual(result, remote.payload)) {
        ensureActive();
        const operationId = crypto.randomUUID();
        await writeSyncMetadata(key(accountId), { accountId, revision: remote.revision, updatedAt: remote.updatedAt,
          base: meta?.base ?? null, pending: true, operationId } satisfies Meta);
        ensureActive();
        try { revision = await push(result, remote.revision, operationId); }
        catch (cause) {
          if (!(cause instanceof Error) || (cause as Error & {status?:number}).status !== 409) throw cause;
          remote = await pull();
          ensureActive();
          if (!remote.payload) throw cause;
          dirty = false;
          const retryLocal = await local();
          ensureActive();
          if (dirty) { queued = true; return; }
          const retryMerge = mergeBackups(meta?.base ?? null, retryLocal, remote.payload);
          if (retryMerge.conflicts.length) {
            await writeSyncMetadata(key(accountId), { accountId, revision: remote.revision,
              updatedAt: remote.updatedAt, base: meta?.base ?? null, pending: true,
              conflicts: retryMerge.conflicts.slice(0, 30), conflictLocal: retryLocal, conflictRemote: remote.payload } satisfies Meta);
            blocked = true;
            emit("conflict", true, "Другое устройство изменило те же записи. Автоматическая перезапись остановлена.", remote.updatedAt);
            return;
          }
          result = retryMerge.payload;
          if (!backupsEqual(result, retryLocal)) { ensureActive(); await restore(result); }
          if (!backupsEqual(result, remote.payload)) {
            const retryOperationId = crypto.randomUUID();
            await writeSyncMetadata(key(accountId), { accountId, revision: remote.revision, updatedAt: remote.updatedAt,
              base: meta?.base ?? null, pending: true, operationId: retryOperationId } satisfies Meta);
            ensureActive();
            revision = await push(result, remote.revision, retryOperationId);
          } else revision = remote.revision;
        }
      }
      const updatedAt = revision === remote.revision ? remote.updatedAt : new Date().toISOString();
      await writeSyncMetadata(key(accountId), { accountId, revision, updatedAt, base: result, pending: false } satisfies Meta);
      clearRetry(); retryDelay = 2000; emit("synced", false, "Все изменения синхронизированы.", updatedAt);
    } catch (cause) {
      if (stopped || !isStorageScopeCurrent(accountId)) return;
      if ((cause as { status?: number })?.status === 401) { onUnauthorized?.(); return; }
      await savePending().catch(() => undefined);
      dirty = true;
      const status = (cause as { status?: number })?.status;
      // A rejected payload will not become valid simply by retrying. Keep
      // the local copy, and resume only on explicit user action.
      blocked = localValidationFailed || (status !== undefined && status >= 400 && status < 500 && ![408, 409, 425, 429].includes(status));
      const detail = cause instanceof Error ? cause.message : "Не удалось выполнить синхронизацию.";
      emit("error", true, blocked ? detail + " Автоматическая отправка приостановлена. Повторите вручную после устранения причины." : detail);
      if (!stopped && !blocked) deferRetry();
    } finally { running = false; if (queued && !stopped) { queued = false; schedule(); } }
  };
  const changed = (event: MessageEvent) => {
    if ((event.data as {scope?:unknown})?.scope !== accountId) return;
    dirty = true; schedule();
  };
  const online = () => { if (!blocked) { clearRetry(); retryDelay = 2000; dirty = true; void run(); } };
  const offline = () => { if (blocked) return; dirty = true; void savePending().catch(() => undefined); emit("offline", true, "Нет соединения. Изменения поставлены в очередь."); };
  channel?.addEventListener("message", changed);
  window.addEventListener("online", online); window.addEventListener("offline", offline);
  poll = setInterval(() => void run(), 5000);
  void run();
  return {
    retry: () => { blocked = false; dirty = true; clearRetry(); retryDelay = 2000; void run(); },
    resolveConflict: async (strategy: "local" | "remote") => {
      ensureActive();
      if (!navigator.onLine) { emit("offline", true, "Для разрешения конфликта необходимо подключение к интернету."); return; }
      const meta = await readSyncMetadata<Meta>(key(accountId));
      if (!meta?.conflictLocal || !meta.conflictRemote || meta.revision === null) {
        emit("error", true, "Сохранённые данные конфликта не найдены. Повторите синхронизацию.");
        return;
      }
      try {
        // Never resolve a stale conflict snapshot over edits made since it appeared.
        if (!backupsEqual(await local(), meta.conflictLocal)) {
          blocked = false; dirty = true; clearRetry(); void run(); return;
        }
        const resolved = mergeBackups(meta.base, meta.conflictLocal, meta.conflictRemote, strategy);
        if (resolved.conflicts.length) throw new Error("Не удалось разрешить все конфликтующие поля.");
        ensureActive();
        const operationId = crypto.randomUUID();
        await writeSyncMetadata(key(accountId), { ...meta, operationId, pending: true } satisfies Meta);
        ensureActive();
        const revision = await push(resolved.payload, meta.revision, operationId);
        ensureActive();
        await restore(resolved.payload);
        const updatedAt = new Date().toISOString();
        await writeSyncMetadata(key(accountId), { accountId, revision, updatedAt, base: resolved.payload, pending: false } satisfies Meta);
        blocked = false; clearRetry(); retryDelay = 2000;
        emit("synced", false, strategy === "local" ? "Конфликт разрешён: выбраны изменения этого устройства; остальные независимые изменения сохранены." :
          "Конфликт разрешён: выбраны серверные значения; остальные независимые изменения сохранены.", updatedAt);
      } catch (cause) {
        if ((cause as { status?: number })?.status === 401) { onUnauthorized?.(); return; }
        emit("error", true, cause instanceof Error ? cause.message : "Не удалось разрешить конфликт.");
      }
    },
    stop: () => { stopped = true; if (debounce) clearTimeout(debounce); clearRetry();
      if (poll) clearInterval(poll); channel?.removeEventListener("message", changed); channel?.close();
      window.removeEventListener("online", online); window.removeEventListener("offline", offline); },
  };
}
