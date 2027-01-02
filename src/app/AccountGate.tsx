import { useEffect, useState, type FormEvent, type ReactNode } from "react";
import { Eye, EyeOff, LockKeyhole, LogIn } from "lucide-react";
import { activateAccountWorkspace } from "./accountSync";
import { setStorageScope } from "./storage";

export type Account = { id: string; email: string; createdAt: string; age: number | null };
type Session = { account: Account; conflicts: string[] };
type GateState = { status: "checking" | "guest" | "unavailable" } | { status: "authenticated"; session: Session };

export async function readApiError(response: Response): Promise<string> {
  try {
    const body = await response.json() as { error?: unknown };
    if (typeof body.error === "string") return body.error;
  } catch { /* Non-JSON service errors. */ }
  return `Ошибка запроса (${response.status}).`;
}

async function readSession(): Promise<Account | null> {
  const response = await fetch("/api/auth/me", { credentials: "same-origin", cache: "no-store" });
  if (response.status === 401) return null;
  if (!response.ok) throw new Error(await readApiError(response));
  const { user } = await response.json() as { user: Account | null };
  if (user !== null && (!user || typeof user.id !== "string" || typeof user.email !== "string" || (user.age !== null && user.age !== undefined && (!Number.isInteger(user.age) || user.age < 0 || user.age > 120)))) throw new Error("Некорректный ответ сервера.");
  return user;
}

export function AccountGate({ children }: { children: (session: Session) => ReactNode }) {
  const [state, setState] = useState<GateState>({ status: "checking" });
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let active = true;
    void readSession().then(async account => {
      if (!active) return;
      if (!account) {
        setStorageScope("guest");
        setState({ status: "guest" });
        return;
      }
      const activation = await activateAccountWorkspace(account.id);
      if (active) setState({ status: "authenticated", session: { account, conflicts: activation.conflicts } });
    }).catch(() => { if (active) setState({ status: "unavailable" }); });
    return () => { active = false; };
  }, [attempt]);

  useEffect(() => {
    // A different tab changed the shared session. Reload before mounting any
    // other workspace; do not switch scopes under mounted medical components.
    const changed = (event: StorageEvent) => {
      if (event.key === "life-maps:active-storage-scope") window.location.reload();
    };
    window.addEventListener("storage", changed);
    return () => window.removeEventListener("storage", changed);
  }, []);

  const accountId = state.status === "authenticated" ? state.session.account.id : null;
  useEffect(() => {
    if (!accountId) return;
    let active = true;
    const verify = () => {
      void readSession().then(account => {
        if (active && account?.id !== accountId) window.location.reload();
      }).catch(() => { /* An already verified open session can keep working offline. */ });
    };
    const interval = window.setInterval(verify, 30_000);
    window.addEventListener("focus", verify);
    window.addEventListener("online", verify);
    return () => { active = false; window.clearInterval(interval); window.removeEventListener("focus", verify); window.removeEventListener("online", verify); };
  }, [accountId]);

  if (state.status === "authenticated") return <>{children(state.session)}</>;
  return <main className="flex min-h-[100dvh] items-center justify-center bg-background p-4 sm:p-8">
    <section className="w-full max-w-md space-y-5 rounded-2xl border border-border bg-card p-6 shadow-sm sm:p-8">
      <div className="space-y-2">
        <div className="flex size-12 items-center justify-center rounded-xl bg-primary/10 text-primary"><LockKeyhole aria-hidden="true" size={24} /></div>
        <h1 className="text-2xl font-bold">Life Maps</h1>
        <p className="text-sm text-muted-foreground">Войдите в аккаунт, чтобы открыть вашу карту жизни и медицинские записи.</p>
      </div>
      {state.status === "checking" ? <p role="status" aria-busy="true" className="text-sm text-muted-foreground">Проверка сессии…</p>
        : state.status === "unavailable" ? <div className="space-y-3">
          <p role="alert" className="text-sm text-muted-foreground">Не удалось проверить сессию. Проверьте интернет-соединение и повторите попытку. Ваши данные сохранены.</p>
          <button type="button" onClick={() => { setState({ status: "checking" }); setAttempt(i => i + 1); }} className="min-h-11 w-full rounded-lg bg-primary px-4 font-medium text-primary-foreground">Повторить</button>
        </div> : <AccountForm onAuthenticated={session => setState({ status: "authenticated", session })} />}
    </section>
  </main>;
}

function AccountForm({ onAuthenticated }: { onAuthenticated: (session: Session) => void }) {
  const [mode, setMode] = useState<"login" | "register">("login");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [age, setAge] = useState("");
  const [needsAge, setNeedsAge] = useState(false);
  const [pendingAccount, setPendingAccount] = useState<Account | null>(null);
  const [visible, setVisible] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [claimGuest, setClaimGuest] = useState(false);
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      if (needsAge && pendingAccount) {
        const response = await fetch("/api/auth/profile", { method: "PATCH", credentials: "same-origin",
          headers: { "Content-Type": "application/json" }, body: JSON.stringify({ age: Number(age) }) });
        if (!response.ok) throw new Error(await readApiError(response));
        const account = await readSession();
        if (!account || account.age === null || account.age === undefined) throw new Error("Не удалось сохранить возраст профиля.");
        const activation = await activateAccountWorkspace(account.id, claimGuest);
        onAuthenticated({ account, conflicts: activation.conflicts });
        return;
      }
      const response = await fetch(`/api/auth/${mode}`, {
        method: "POST", credentials: "same-origin", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email, password, ...(mode === "register" ? { age: Number(age) } : {}) }),
      });
      if (!response.ok) throw new Error(await readApiError(response));
      // Verify that the browser actually holds the server session before opening data.
      const account = await readSession();
      if (!account) throw new Error("Не удалось подтвердить сессию. Повторите вход.");
      if (account.age === null || account.age === undefined) {
        setPendingAccount(account);
        setNeedsAge(true);
        setAge("");
        return;
      }
      const activation = await activateAccountWorkspace(account.id, claimGuest);
      onAuthenticated({ account, conflicts: activation.conflicts });
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Не удалось выполнить вход.");
    } finally { setBusy(false); }
  }

  return <>
    <div className="flex rounded-lg bg-muted/60 p-1">
      {(["login", "register"] as const).map(value => <button key={value} type="button" disabled={busy} aria-pressed={mode === value}
        onClick={() => { setMode(value); setPassword(""); setAge(""); setNeedsAge(false); setPendingAccount(null); setVisible(false); setError(null); }}
        className={`min-h-10 flex-1 rounded-md px-2 text-sm ${mode === value ? "bg-card font-semibold text-foreground shadow-sm" : "text-muted-foreground"}`}>{value === "login" ? "Вход" : "Регистрация"}</button>)}
    </div>
    <form onSubmit={submit} className="space-y-4" aria-busy={busy}>
      <label className="block space-y-1 text-sm">
        <span>Электронная почта</span>
        <input type="email" autoComplete="email" required maxLength={254} disabled={busy} value={email} onChange={event => setEmail(event.target.value)} className="min-h-11 w-full rounded-lg border border-border bg-background px-3 outline-none focus-visible:ring-2 focus-visible:ring-primary" />
      </label>
      {(mode === "register" || needsAge) && <label className="block space-y-1 text-sm"><span>{needsAge ? "Укажите возраст профиля" : "Сколько вам лет?"}</span><input aria-label="Возраст при регистрации" type="number" min={0} max={120} step={1} required disabled={busy} value={age} onChange={event => setAge(event.target.value)} placeholder="Возраст" className="min-h-11 w-full rounded-lg border border-border bg-background px-3 outline-none focus-visible:ring-2 focus-visible:ring-primary"/><span className="block text-xs text-muted-foreground">Возраст нужен для формирования персонального списка профилактических обследований.</span></label>}
      <div className="space-y-1">
        <label htmlFor="account-password" className="text-sm">Пароль {mode === "register" ? "(не менее 12 символов)" : ""}</label>
        <div className="relative">
          <input id="account-password" type={visible ? "text" : "password"} autoComplete={mode === "register" ? "new-password" : "current-password"} required minLength={mode === "register" ? 12 : 1} maxLength={256} disabled={busy} value={password} onChange={event => setPassword(event.target.value)} className="min-h-11 w-full rounded-lg border border-border bg-background pl-3 pr-12 outline-none focus-visible:ring-2 focus-visible:ring-primary" />
          <button type="button" aria-label={visible ? "Скрыть пароль" : "Показать пароль"} onClick={() => setVisible(value => !value)} className="absolute inset-y-0 right-0 flex w-11 items-center justify-center text-muted-foreground">{visible ? <EyeOff size={18} /> : <Eye size={18} />}</button>
        </div>
      </div>
      <label className="flex items-start gap-2 text-xs text-muted-foreground"><input type="checkbox" checked={claimGuest} disabled={busy} onChange={event => setClaimGuest(event.target.checked)} className="mt-0.5" /> Перенести мои прежние локальные записи без аккаунта (если есть)</label>
      {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
      <button type="submit" disabled={busy} className="flex min-h-11 w-full items-center justify-center gap-2 rounded-lg bg-primary px-4 text-sm font-medium text-primary-foreground disabled:opacity-50"><LogIn size={16} /> {busy ? "Подождите…" : mode === "register" ? "Создать аккаунт" : "Войти"}</button>
      {mode === "register" && <p className="text-xs text-muted-foreground">Подтверждение почты и восстановление пароля пока недоступны.</p>}
      {needsAge && <p className="text-xs text-muted-foreground">Для уже существующего аккаунта возраст нужен, чтобы показать подходящие возрастные этапы профилактики.</p>}
    </form>
  </>;
}
