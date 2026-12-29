import { useState, type FormEvent } from "react";
import { LineChart, Line, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer } from "recharts";
import { usePersistentState } from "./storage";
import { filterTracking, freshDraft, localDate, periodStart, toTrackingRecord, type TrackingDraft, type TrackingRecord } from "./currentTrackingModel";

const field = "mt-1 w-full rounded-lg border border-border bg-background px-3 py-2 text-sm text-foreground";
const button = "rounded-lg border border-border px-3 py-2 text-sm hover:bg-muted disabled:opacity-50";
function Trend({ title, unit, data }: { title: string; unit: string; data: { timestamp: number; value: number }[] }) {
  return <section className="rounded-xl border border-border bg-card p-4">
    <h3 className="mb-3 font-semibold">{title} · {unit}</h3>
    {!data.length ? <p className="text-sm text-muted-foreground">Нет измерений за выбранный период.</p> :
      <div className="h-56 min-w-0"><ResponsiveContainer width="100%" height="100%">
        <LineChart data={data} margin={{ top: 10, right: 12, bottom: 5, left: 0 }}>
          <CartesianGrid strokeDasharray="3 3" opacity={0.3} />
          <XAxis dataKey="timestamp" type="number" domain={["dataMin", "dataMax"]} tickFormatter={v => new Date(v).toLocaleString("ru-RU", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" })} tick={{ fontSize: 10 }} />
          <YAxis domain={["auto", "auto"]} width={45} tick={{ fontSize: 11 }} />
          <Tooltip labelFormatter={v => new Date(Number(v)).toLocaleString("ru-RU")} formatter={v => [v, unit]} />
          <Line type="linear" dataKey="value" stroke="#2c5f5a" strokeWidth={2} dot={{ r: 4 }} isAnimationActive={false} />
        </LineChart>
      </ResponsiveContainer></div>}
  </section>;
}

export function CurrentTrackingSection() {
  const [records, setRecords, ready, storageError] = usePersistentState<TrackingRecord[]>("currentTracking", []);
  const [draft, setDraft] = useState(freshDraft);
  const [editing, setEditing] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [from, setFrom] = useState(() => periodStart(7));
  const [to, setTo] = useState(() => localDate(new Date()));
  const [fromTime, setFromTime] = useState("");
  const [toTime, setToTime] = useState("");
  const [kind, setKind] = useState<"all" | "temperature" | "glucose" | "medication">("all");
  const update = <K extends keyof TrackingDraft>(key: K, value: TrackingDraft[K]) => setDraft(previous => ({ ...previous, [key]: value }));
  const selected = filterTracking(records, from, to, fromTime, toTime);
  const history = selected.filter(record => kind === "all" || record[kind] !== undefined).reverse();
  const points = (value: (record: TrackingRecord) => number | undefined) => selected.flatMap(record => {
    const reading = value(record);
    return reading === undefined ? [] : [{ timestamp: new Date(record.date + "T" + record.time).getTime(), value: reading }];
  });
  function submit(event: FormEvent) {
    event.preventDefault();
    const record = toTrackingRecord(draft, editing ?? crypto.randomUUID());
    if (!record) { setError("Заполните дату, время и хотя бы один показатель. Для таблетки укажите название."); return; }
    setRecords(previous => editing ? previous.map(item => item.id === editing ? record : item) : [...previous, record]);
    setError(""); setEditing(null); setDraft(freshDraft());
    if ((from && record.date < from) || (to && record.date > to)) { setFrom(record.date < from ? record.date : from); setTo(record.date > to ? record.date : to); }
    setKind("all"); setFromTime(""); setToTime("");
  }
  function edit(record: TrackingRecord) {
    setEditing(record.id); setError("");
    setDraft({ date: record.date, time: record.time, temperature: String(record.temperature ?? ""), glucose: String(record.glucose?.value ?? ""), unit: record.glucose?.unit ?? "mmol/L", medication: record.medication?.name ?? "", dose: record.medication?.dose ?? "" });
    document.getElementById("tracking-form")?.scrollIntoView({ block: "start", behavior: "smooth" });
  }
  return <div className="mx-auto max-w-5xl space-y-5 p-4 sm:p-7">
    <header><h1 className="text-2xl font-bold">Отслеживаю сейчас</h1><p className="mt-1 text-sm text-muted-foreground">Температура, сахар и приём таблеток по дате и времени.</p></header>
    {storageError && <p role="alert" className="text-sm text-red-600">{storageError}</p>}
    <form id="tracking-form" onSubmit={submit} className="space-y-4 rounded-xl border border-border bg-card p-4">
      <h2 className="font-semibold">{editing ? "Редактирование записи" : "Новая запись"}</h2>
      <div className="grid grid-cols-2 gap-3">
        <label className="text-sm">Дата<input type="date" required value={draft.date} onChange={e => update("date", e.target.value)} className={field} /></label>
        <label className="text-sm">Время<input type="time" required value={draft.time} onChange={e => update("time", e.target.value)} className={field} /></label>
      </div>
      <p className="text-sm text-muted-foreground">Заполните только нужные поля.</p>
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="text-sm">Температура, °C<input inputMode="decimal" placeholder="36,6" value={draft.temperature} onChange={e => update("temperature", e.target.value)} className={field} /></label>
        <div className="grid grid-cols-[1fr_auto] gap-2">
          <label className="text-sm">Сахар<input inputMode="decimal" placeholder="5,2" value={draft.glucose} onChange={e => update("glucose", e.target.value)} className={field} /></label>
          <label className="text-sm">Единицы<select value={draft.unit} onChange={e => update("unit", e.target.value as TrackingDraft["unit"])} className={field}><option value="mmol/L">ммоль/л</option><option value="mg/dL">мг/дл</option></select></label>
        </div>
        <label className="text-sm">Таблетки — название<input maxLength={120} value={draft.medication} onChange={e => update("medication", e.target.value)} className={field} /></label>
        <label className="text-sm">Доза (необязательно)<input maxLength={120} placeholder="Например, 1 таблетка" value={draft.dose} onChange={e => update("dose", e.target.value)} className={field} /></label>
      </div>
      {error && <p role="alert" className="text-sm text-red-600">{error}</p>}
      <div className="flex gap-2"><button disabled={!ready || !!storageError} className="rounded-lg bg-primary px-4 py-2 text-sm font-medium text-primary-foreground disabled:opacity-50" type="submit">{editing ? "Сохранить изменения" : "Добавить запись"}</button>
        {editing && <button type="button" className={button} onClick={() => { setEditing(null); setDraft(freshDraft()); setError(""); }}>Отмена</button>}</div>
    </form>
    <section className="space-y-3 rounded-xl border border-border bg-card p-4">
      <h2 className="font-semibold">Динамика и история</h2>
      <div className="flex flex-wrap gap-2">{[1, 7, 30].map(days => <button type="button" key={days} className={button} onClick={() => { setFrom(periodStart(days)); setTo(localDate(new Date())); setFromTime(""); setToTime(""); }}>{days === 1 ? "Сегодня" : days + " дней"}</button>)}<button type="button" className={button} onClick={() => { setFrom(""); setTo(""); setFromTime(""); setToTime(""); }}>Всё время</button></div>
      <div className="grid grid-cols-2 gap-3"><label className="text-sm">С<input type="date" className={field} value={from} onChange={e => setFrom(e.target.value)} /></label><label className="text-sm">По<input type="date" className={field} value={to} onChange={e => setTo(e.target.value)} /></label></div>
      <div className="grid grid-cols-2 gap-3"><label className="text-sm">Время с<input type="time" className={field} value={fromTime} onChange={e => setFromTime(e.target.value)} /></label><label className="text-sm">Время по<input type="time" className={field} value={toTime} onChange={e => setToTime(e.target.value)} /></label></div>
      {fromTime && toTime && fromTime > toTime && <p role="alert" className="text-sm text-red-600">Время начала позже времени окончания.</p>}
      {from && to && from > to && <p role="alert" className="text-sm text-red-600">Дата начала позже даты окончания.</p>}
      <div className="flex flex-wrap gap-2">{([["all", "Все"], ["temperature", "Температура"], ["glucose", "Сахар"], ["medication", "Таблетки"]] as const).map(([value, label]) => <button type="button" key={value} aria-pressed={kind === value} className={button + (kind === value ? " bg-muted font-semibold" : "")} onClick={() => setKind(value)}>{label}</button>)}</div>
    </section>
    {(kind === "all" || kind === "temperature") && <Trend title="Температура" unit="°C" data={points(r => r.temperature)} />}
    {(kind === "all" || kind === "glucose") && <Trend title="Сахар" unit="ммоль/л" data={points(r => r.glucose?.unit === "mmol/L" ? r.glucose.value : undefined)} />}
    {(kind === "all" || kind === "glucose") && selected.some(r => r.glucose?.unit === "mg/dL") && <Trend title="Сахар" unit="мг/дл" data={points(r => r.glucose?.unit === "mg/dL" ? r.glucose.value : undefined)} />}
    <section className="space-y-2 rounded-xl border border-border bg-card p-4"><h2 className="font-semibold">Записи ({history.length})</h2>
      {!history.length && <p className="text-sm text-muted-foreground">Нет записей за выбранный период.</p>}
      {history.map(record => <article key={record.id} className="flex flex-wrap items-center justify-between gap-3 border-t border-border py-3 text-sm">
        <div><p className="font-medium">{record.date.split("-").reverse().join(".")} · {record.time}</p>
          {record.temperature !== undefined && <p>Температура: {record.temperature} °C</p>}
          {record.glucose && <p>Сахар: {record.glucose.value} {record.glucose.unit === "mmol/L" ? "ммоль/л" : "мг/дл"}</p>}
          {record.medication && <p>Таблетки: {record.medication.name}{record.medication.dose && " · " + record.medication.dose}</p>}</div>
        <div className="flex gap-2"><button type="button" className={button} disabled={!ready || !!storageError} onClick={() => edit(record)}>Изменить</button><button type="button" className={button} disabled={!ready || !!storageError} onClick={() => { if (window.confirm("Удалить запись?")) { setRecords(previous => previous.filter(r => r.id !== record.id)); if (editing === record.id) { setEditing(null); setDraft(freshDraft()); } } }}>Удалить</button></div>
      </article>)}
    </section>
  </div>;
}
