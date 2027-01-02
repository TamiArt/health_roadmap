import { useState, type FormEvent } from "react";
import { Plus, Trash2 } from "lucide-react";
import { usePersistentState } from "./storage";
import { createId } from "./shared";

type IllnessRecord = { id: string; date: string; title: string; details: string; doctorConclusion: string; author: "user" | "ai" };
type HereditaryRecord = { id: string; relation: string; condition: string; procedures: string; notes: string };

const today = () => {
  const date = new Date();
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
};

export function BriefIllnessHistory({ storageKey = "illnessHistory" }: { storageKey?: string }) {
  const [records, setRecords, ready, error, conflict] = usePersistentState<IllnessRecord[]>(storageKey, []);
  const [date, setDate] = useState(today);
  const [title, setTitle] = useState("");
  const [details, setDetails] = useState("");
  const [conclusion, setConclusion] = useState("");
  const [author, setAuthor] = useState<"user" | "ai">("user");
  const [open, setOpen] = useState(false);
  if (!ready) return <p role="status" className="text-xs text-muted-foreground">Загрузка истории болезни…</p>;
  if (error) return <p role="alert" className="text-xs text-red-600">{error}</p>;
  function save(event: FormEvent) {
    event.preventDefault();
    const name = title.trim(), summary = details.trim(), doctor = conclusion.trim();
    if (!name || name.length > 160 || summary.length > 2000 || doctor.length > 2000) return;
    setRecords(previous => [...previous, { id: createId(), date, title: name, details: summary, doctorConclusion: doctor, author }].sort((a,b) => b.date.localeCompare(a.date)));
    setTitle(""); setDetails(""); setConclusion(""); setAuthor("user"); setOpen(false);
  }
  return <section className="space-y-3">
    <div className="flex items-start justify-between gap-3"><div><h2 className="text-sm font-semibold text-foreground">Краткая история болезни</h2><p className="text-xs text-muted-foreground">Перенесённые заболевания и заключения врачей по датам.</p></div><button type="button" onClick={() => setOpen(value => !value)} className="inline-flex items-center gap-1 rounded-lg border border-primary/30 px-3 py-2 text-xs text-primary"><Plus size={13}/> Добавить</button></div>
    {conflict && <p role="status" className="text-xs text-amber-800">Записи изменены в другом окне. Загружена последняя сохранённая версия.</p>}
    {open && <form onSubmit={save} className="space-y-2 rounded-xl border border-border bg-card p-3">
      <label className="block text-xs text-muted-foreground">Дата<input aria-label="Дата заболевания" type="date" required value={date} onChange={event => setDate(event.target.value)} className="mt-1 w-full rounded-lg border border-border bg-background p-2 text-foreground"/></label>
      <label className="block text-xs text-muted-foreground">Заболевание или событие<input aria-label="Название заболевания" required maxLength={160} value={title} onChange={event => setTitle(event.target.value)} placeholder="Например, пневмония" className="mt-1 w-full rounded-lg border border-border bg-background p-2 text-foreground"/></label>
      <label className="block text-xs text-muted-foreground">Краткое описание<textarea aria-label="Описание заболевания" maxLength={2000} rows={2} value={details} onChange={event => setDetails(event.target.value)} placeholder="Симптомы, лечение, госпитализация…" className="mt-1 w-full rounded-lg border border-border bg-background p-2 text-foreground"/></label>
      <label className="block text-xs text-muted-foreground">Заключение врача<textarea aria-label="Заключение врача" maxLength={2000} rows={2} value={conclusion} onChange={event => setConclusion(event.target.value)} placeholder="Текст заключения или рекомендаций" className="mt-1 w-full rounded-lg border border-border bg-background p-2 text-foreground"/></label>
      <label className="block text-xs text-muted-foreground">Кто добавил<select aria-label="Автор записи" value={author} onChange={event => setAuthor(event.target.value as "user"|"ai")} className="mt-1 w-full rounded-lg border border-border bg-background p-2 text-foreground"><option value="user">Пользователь</option><option value="ai">ИИ (по подтверждённой информации)</option></select></label>
      <button type="submit" className="rounded-lg bg-primary px-3 py-2 text-xs font-medium text-primary-foreground">Сохранить запись</button>
    </form>}
    {records.length ? <ol className="space-y-2">{records.map(record => <li key={record.id} className="rounded-xl border border-border bg-card p-3"><div className="flex items-start justify-between gap-2"><div><p className="text-sm font-semibold text-foreground">{record.title}</p><p className="text-[11px] text-muted-foreground">{record.date} · {record.author === "ai" ? "Добавлено ИИ" : "Добавлено пользователем"}</p></div><button type="button" aria-label={`Удалить запись ${record.title}`} onClick={() => { if (window.confirm("Удалить запись из истории болезни?")) setRecords(previous => previous.filter(item => item.id !== record.id)); }} className="rounded p-1 text-muted-foreground hover:text-red-600"><Trash2 size={14}/></button></div>{record.details && <p className="mt-2 whitespace-pre-wrap text-xs text-muted-foreground">{record.details}</p>}{record.doctorConclusion && <p className="mt-2 whitespace-pre-wrap border-l-2 border-primary/30 pl-2 text-xs text-foreground"><strong>Заключение врача:</strong> {record.doctorConclusion}</p>}</li>)}</ol> : <p className="rounded-xl border border-dashed border-border p-5 text-center text-xs text-muted-foreground">История пока не заполнена. Добавьте перенесённые заболевания и заключения.</p>}
  </section>;
}

export function HereditaryConditions({ storageKey = "hereditaryConditions" }: { storageKey?: string }) {
  const [records, setRecords, ready, error, conflict] = usePersistentState<HereditaryRecord[]>(storageKey, []);
  const [relation, setRelation] = useState("Мать");
  const [condition, setCondition] = useState("");
  const [procedures, setProcedures] = useState("");
  const [notes, setNotes] = useState("");
  const [open, setOpen] = useState(false);
  if (!ready) return <p role="status" className="text-xs text-muted-foreground">Загрузка семейного анамнеза…</p>;
  if (error) return <p role="alert" className="text-xs text-red-600">{error}</p>;
  function save(event: FormEvent) {
    event.preventDefault();
    const disease = condition.trim(), operation = procedures.trim(), comment = notes.trim();
    if (!disease && !operation && !comment) return;
    if (disease.length > 160 || operation.length > 500 || comment.length > 1500) return;
    setRecords(previous => [...previous, { id: createId(), relation, condition: disease, procedures: operation, notes: comment }]);
    setCondition(""); setProcedures(""); setNotes(""); setOpen(false);
  }
  return <section className="space-y-3">
    <div className="flex items-start justify-between gap-3"><div><h2 className="text-sm font-semibold text-foreground">Наследственные заболевания</h2><p className="text-xs text-muted-foreground">Семейный анамнез: родство, заболевания, операции и комментарии.</p></div><button type="button" onClick={() => setOpen(value => !value)} className="inline-flex items-center gap-1 rounded-lg border border-primary/30 px-3 py-2 text-xs text-primary"><Plus size={13}/> Добавить</button></div>
    {conflict && <p role="status" className="text-xs text-amber-800">Записи изменены в другом окне. Загружена последняя сохранённая версия.</p>}
    {open && <form onSubmit={save} className="space-y-2 rounded-xl border border-border bg-card p-3">
      <label className="block text-xs text-muted-foreground">Степень родства<select aria-label="Степень родства" value={relation} onChange={event => setRelation(event.target.value)} className="mt-1 w-full rounded-lg border border-border bg-background p-2 text-foreground">{["Мать","Отец","Сестра","Брат","Дочь","Сын","Бабушка","Дедушка","Тётя","Дядя","Другое"].map(value => <option key={value}>{value}</option>)}</select></label>
      <label className="block text-xs text-muted-foreground">Заболевание<input aria-label="Наследственное заболевание" maxLength={160} value={condition} onChange={event => setCondition(event.target.value)} placeholder="Например, сахарный диабет 2 типа" className="mt-1 w-full rounded-lg border border-border bg-background p-2 text-foreground"/></label>
      <label className="block text-xs text-muted-foreground">Перенесённые операции<textarea aria-label="Операции родственника" maxLength={500} rows={2} value={procedures} onChange={event => setProcedures(event.target.value)} className="mt-1 w-full rounded-lg border border-border bg-background p-2 text-foreground"/></label>
      <label className="block text-xs text-muted-foreground">Другой комментарий<textarea aria-label="Комментарий о родственнике" maxLength={1500} rows={2} value={notes} onChange={event => setNotes(event.target.value)} className="mt-1 w-full rounded-lg border border-border bg-background p-2 text-foreground"/></label>
      <button type="submit" className="rounded-lg bg-primary px-3 py-2 text-xs font-medium text-primary-foreground">Сохранить</button>
    </form>}
    {records.length ? <ul className="space-y-2">{records.map(record => <li key={record.id} className="rounded-xl border border-border bg-card p-3"><div className="flex items-start justify-between gap-2"><p className="text-sm font-semibold text-foreground">{record.relation}</p><button type="button" aria-label={`Удалить запись: ${record.relation}`} onClick={() => { if (window.confirm("Удалить запись семейного анамнеза?")) setRecords(previous => previous.filter(item => item.id !== record.id)); }} className="rounded p-1 text-muted-foreground hover:text-red-600"><Trash2 size={14}/></button></div>{record.condition && <p className="mt-1 text-xs text-foreground">Заболевание: {record.condition}</p>}{record.procedures && <p className="mt-1 whitespace-pre-wrap text-xs text-muted-foreground">Операции: {record.procedures}</p>}{record.notes && <p className="mt-1 whitespace-pre-wrap text-xs text-muted-foreground">{record.notes}</p>}</li>)}</ul> : <p className="rounded-xl border border-dashed border-border p-5 text-center text-xs text-muted-foreground">Семейный анамнез пока не заполнен.</p>}
  </section>;
}
