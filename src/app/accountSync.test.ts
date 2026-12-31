import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { BackupPayload } from "./storage";

const fixture = vi.hoisted(() => ({
  metadata: undefined as unknown,
  payload: { format: "life-maps-backup", schemaVersion: 1, exportedAt: "2026-12-30T00:00:00Z", records: { preventiveChecklist: { checkup: true } } } as BackupPayload,
  exportBackup: vi.fn(),
}));
vi.mock("./storage", () => ({
  exportBackup: fixture.exportBackup,
  readSyncMetadata: async () => fixture.metadata,
  writeSyncMetadata: async (_: string, value: unknown) => { fixture.metadata = value; },
  isStorageScopeCurrent: () => true,
  importBackup: vi.fn(),
  clearStorageWorkspace: vi.fn(),
  getStorageScope: () => "account",
  setStorageScope: vi.fn(),
}));
import { startAccountSync, type SyncView } from "./accountSync";

const initial = { payload: null, revision: null, updatedAt: null };
const timestamp = "2026-12-30T00:00:00.000Z";
let controller: ReturnType<typeof startAccountSync> | undefined;
let views: SyncView[];
let puts: number, polls: number;
let failure: number;
let remote: { payload: BackupPayload | null; revision: number | null; updatedAt: string | null };
let unauthorized: () => void;
const json = (value: unknown, status = 200) => new Response(JSON.stringify(value), { status });

beforeEach(() => {
  vi.useFakeTimers();
  fixture.metadata = undefined;
  fixture.exportBackup.mockReset().mockImplementation(async () => new Blob([JSON.stringify(fixture.payload)]));
  vi.stubGlobal("window", new EventTarget());
  vi.stubGlobal("navigator", { onLine: true });
  vi.stubGlobal("BroadcastChannel", class extends EventTarget { close() {} });
  puts = 0; polls = 0; failure = 0; views = []; remote = { ...initial }; unauthorized = vi.fn();
  vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
    if (url === "/api/sync/status") { polls++; return json({ revision: remote.revision, updatedAt: remote.updatedAt }); }
    if (init?.method !== "PUT") return json(remote);
    puts++;
    if (failure) return json({ error: "Temporary or rejected payload" }, failure);
    const data = JSON.parse(String(init.body));
    remote = { payload: data.payload, revision: (remote.revision ?? 0) + 1, updatedAt: timestamp };
    return json({ revision: remote.revision });
  }));
});
afterEach(() => {
  controller?.stop(); controller = undefined;
  vi.useRealTimers(); vi.unstubAllGlobals();
});
async function start() {
  controller = startAccountSync("account", result => views.push(result), unauthorized);
  await vi.advanceTimersByTimeAsync(0);
}

describe("account synchronization scheduling", () => {
  it("stops automatic attempts after HTTP 400, retains pending data, and resumes only on manual retry", async () => {
    failure = 400;
    await start();
    expect(puts).toBe(1);
    expect(views.at(-1)).toMatchObject({ status: "error", pending: true });
    expect(fixture.metadata).toMatchObject({ pending: true });
    await vi.advanceTimersByTimeAsync(60_000);
    expect(puts).toBe(1);
    expect(polls).toBe(1);
    failure = 0;
    controller!.retry();
    await vi.advanceTimersByTimeAsync(0);
    expect(puts).toBe(2);
    expect(remote.payload?.records).toEqual(fixture.payload.records);
    expect(views.at(-1)).toMatchObject({ status: "synced", pending: false });
  });

  it("honors transient retry backoff even when the 5-second poll fires", async () => {
    failure = 503;
    await start();
    expect(puts).toBe(1);
    await vi.advanceTimersByTimeAsync(2000);
    expect(puts).toBe(2);
    await vi.advanceTimersByTimeAsync(3000); // poll at 5 s must not push
    expect(puts).toBe(2);
    await vi.advanceTimersByTimeAsync(1000);
    expect(puts).toBe(3);
    await vi.advanceTimersByTimeAsync(4000); // second poll at 10 s
    expect(puts).toBe(3);
    failure = 0;
    await vi.advanceTimersByTimeAsync(4000);
    expect(puts).toBe(4);
    expect(views.at(-1)?.status).toBe("synced");
  });

  it("only checks the remote revision on idle polls: no repeated PUT, backup encoding or loading state", async () => {
    await start();
    expect(puts).toBe(1);
    await vi.advanceTimersByTimeAsync(20_000);
    expect(polls).toBe(5);
    expect(puts).toBe(1);
    expect(fixture.exportBackup).toHaveBeenCalledTimes(1);
    expect(views.filter(view => view.status === "syncing")).toHaveLength(1);
    expect(views.at(-1)?.status).toBe("synced");
  });
});
