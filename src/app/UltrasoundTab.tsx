import { useEffect, useMemo, useRef, useState } from "react";
import { FileText, Image as ImageIcon, Pencil, Plus, Trash2, Upload, X } from "lucide-react";
import { usePersistentState } from "./storage";
import type { UltrasoundRecord, UltrasoundAttachment } from "./models";
import { createId, INP, validateLabUpload } from "./shared";

const ULTRASOUND_TYPES = [
  "УЗИ органов малого таза",
  "Трансвагинальное УЗИ",
  "УЗИ молочных желёз",
  "УЗИ брюшной полости",
  "УЗИ почек и мочевыводящих путей",
  "УЗИ щитовидной железы",
  "УЗИ сердца (ЭхоКГ)",
  "УЗИ сосудов (допплерография)",
  "УЗИ суставов и мягких тканей",
  "УЗИ беременности / плода",
  "Другое",
] as const;

const today = () => {
  const date = new Date();
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
};

function mimeTypeForFile(file: File): string {
  const extension = file.name.split(".").pop()?.toLowerCase();
  const byExtension: Record<string, string> = {
    pdf: "application/pdf", png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg",
    webp: "image/webp", gif: "image/gif",
  };
  return file.type || byExtension[extension ?? ""] || "application/octet-stream";
}

function validateRecord(type: string, date: string, doctorSurname: string, result: string): string | null {
  if (!type.trim() || type.trim().length > 120) return "Укажите вид УЗИ.";
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return "Укажите корректную дату исследования.";
  const parsed = new Date(date + "T00:00:00");
  if (Number.isNaN(parsed.getTime()) || parsed.getFullYear() !== Number(date.slice(0, 4)) ||
      parsed.getMonth() + 1 !== Number(date.slice(5, 7)) || parsed.getDate() !== Number(date.slice(8, 10))) {
    return "Укажите корректную дату исследования.";
  }
  if (date > today()) return "Дата исследования не может быть в будущем.";
  if (!doctorSurname.trim() || doctorSurname.trim().length > 100) return "Укажите фамилию врача (до 100 символов).";
  if (!result.trim() || result.trim().length > 5000) return "Добавьте текстовое описание результата (до 5000 символов).";
  return null;
}

export function UltrasoundTab({ storageKey = "ultrasoundRecords" }: { storageKey?: string }) {
  const [records, setRecords, ready, error, conflict] = usePersistentState<UltrasoundRecord[]>(storageKey, []);
  const [editing, setEditing] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [type, setType] = useState<string>(ULTRASOUND_TYPES[0]);
  const [customType, setCustomType] = useState("");
  const [date, setDate] = useState(today);
  const [doctorSurname, setDoctorSurname] = useState("");
  const [result, setResult] = useState("");
  const [keptAttachments, setKeptAttachments] = useState<UltrasoundAttachment[]>([]);
  const [newFiles, setNewFiles] = useState<File[]>([]);
  const [formError, setFormError] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  const objectUrls = useMemo(() => {
    const urls = new Map<string, string>();
    records.forEach(record => record.attachments.forEach(file => urls.set(file.id, URL.createObjectURL(file.blob))));
    return urls;
  }, [records]);

  useEffect(() => () => objectUrls.forEach(url => URL.revokeObjectURL(url)), [objectUrls]);

  function resetForm() {
    setEditing(false);
    setEditingId(null);
    setType(ULTRASOUND_TYPES[0]);
    setCustomType("");
    setDate(today());
    setDoctorSurname("");
    setResult("");
    setKeptAttachments([]);
    setNewFiles([]);
    setFormError(null);
    if (fileRef.current) fileRef.current.value = "";
  }

  function startEdit(record: UltrasoundRecord) {
    const isKnownType = (ULTRASOUND_TYPES as readonly string[]).includes(record.type);
    setEditingId(record.id);
    setType(isKnownType ? record.type : "Другое");
    setCustomType(isKnownType ? "" : record.type);
    setDate(record.date);
    setDoctorSurname(record.doctorSurname);
    setResult(record.result);
    setKeptAttachments([...record.attachments]);
    setNewFiles([]);
    setFormError(null);
    setEditing(true);
  }

  function handleFiles(event: React.ChangeEvent<HTMLInputElement>) {
    const selected = Array.from(event.target.files ?? []);
    event.target.value = "";
    if (!selected.length) return;
    if (keptAttachments.length + newFiles.length + selected.length > 3) {
      setFormError("Для одной записи УЗИ можно прикрепить не более трёх файлов.");
      return;
    }
    const validationError = selected.map(validateLabUpload).find(Boolean);
    if (validationError) {
      setFormError(validationError);
      return;
    }
    setNewFiles(previous => [...previous, ...selected]);
    setFormError(null);
  }

  function save() {
    const finalType = type === "Другое" ? customType.trim() : type;
    const validation = validateRecord(finalType, date, doctorSurname, result);
    if (validation) { setFormError(validation); return; }
    if (keptAttachments.length + newFiles.length > 3) {
      setFormError("Для одной записи УЗИ можно прикрепить не более трёх файлов.");
      return;
    }
    const attachments: UltrasoundAttachment[] = [
      ...keptAttachments,
      ...newFiles.map(file => ({
        id: createId(),
        name: file.name,
        mimeType: mimeTypeForFile(file),
        blob: file,
      })),
    ];
    const record: UltrasoundRecord = {
      id: editingId ?? createId(),
      type: finalType,
      date,
      doctorSurname: doctorSurname.trim(),
      result: result.trim(),
      attachments,
    };
    setRecords(previous => {
      const next = editingId
        ? previous.map(item => item.id === editingId ? record : item)
        : [...previous, record];
      return [...next].sort((a, b) => b.date.localeCompare(a.date) || a.type.localeCompare(b.type, "ru"));
    });
    resetForm();
  }

  function removeRecord(record: UltrasoundRecord) {
    if (!window.confirm(`Удалить запись «${record.type}» от ${new Date(record.date + "T00:00:00").toLocaleDateString("ru-RU")} вместе с вложениями?`)) return;
    setRecords(previous => previous.filter(item => item.id !== record.id));
    if (editingId === record.id) resetForm();
  }

  const groups = useMemo(() => {
    const grouped = new Map<string, UltrasoundRecord[]>();
    records.forEach(record => grouped.set(record.type, [...(grouped.get(record.type) ?? []), record]));
    return [...grouped.entries()].sort((a, b) => a[0].localeCompare(b[0], "ru"));
  }, [records]);

  if (!ready) return <p className="text-sm text-muted-foreground">Загрузка архива УЗИ…</p>;
  if (error) return <p role="alert" className="text-sm text-red-600">{error}</p>;

  return (
    <section className="space-y-4">
      <div className="flex items-start justify-between gap-3">
        <div>
          <h2 className="text-base font-semibold text-foreground">Архив УЗИ</h2>
          <p className="mt-1 text-xs leading-relaxed text-muted-foreground">Сохраняйте описания исследований, фамилии врачей и изображения или PDF заключений. Для каждой записи доступно до трёх вложений.</p>
        </div>
        <button type="button" onClick={() => { if (editing) resetForm(); else { setEditing(true); setEditingId(null); setDate(today()); } }}
          className="inline-flex shrink-0 items-center gap-1 rounded-lg bg-primary px-3 py-2 text-xs text-primary-foreground">
          <Plus size={13}/>{editing ? "Отмена" : "Добавить УЗИ"}
        </button>
      </div>

      {conflict && <p role="status" className="rounded-lg border border-amber-300/60 bg-amber-50 px-3 py-2 text-xs text-amber-900">Архив УЗИ был изменён в другой вкладке. Загружена последняя сохранённая версия.</p>}

      {editing && <div className="space-y-3 rounded-xl border border-primary/20 bg-card p-4">
        <h3 className="text-sm font-semibold">{editingId ? "Редактирование записи УЗИ" : "Новая запись УЗИ"}</h3>
        <label className="block text-xs text-muted-foreground">Вид исследования
          <select aria-label="Вид УЗИ" value={type} onChange={event => setType(event.target.value)} className={INP + " mt-1"}>
            {ULTRASOUND_TYPES.map(item => <option key={item} value={item}>{item}</option>)}
          </select>
        </label>
        {type === "Другое" && <label className="block text-xs text-muted-foreground">Название вида УЗИ
          <input aria-label="Свой вид УЗИ" value={customType} maxLength={120} onChange={event => setCustomType(event.target.value)} placeholder="Например, УЗИ лимфатических узлов" className={INP + " mt-1"}/>
        </label>}
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <label className="block text-xs text-muted-foreground">Дата исследования
            <input aria-label="Дата УЗИ" type="date" max={today()} value={date} onChange={event => setDate(event.target.value)} className={INP + " mt-1"}/>
          </label>
          <label className="block text-xs text-muted-foreground">Фамилия врача
            <input aria-label="Фамилия врача УЗИ" value={doctorSurname} maxLength={100} onChange={event => setDoctorSurname(event.target.value)} placeholder="Например, Иванова" className={INP + " mt-1"}/>
          </label>
        </div>
        <label className="block text-xs text-muted-foreground">Описание и результат исследования
          <textarea aria-label="Описание результата УЗИ" value={result} maxLength={5000} rows={5} onChange={event => setResult(event.target.value)}
            placeholder="Заключение, размеры, обнаруженные изменения, рекомендации из протокола…" className={INP + " mt-1 resize-y"}/>
        </label>

        <div className="space-y-2">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-medium text-foreground">Фото и PDF ({keptAttachments.length + newFiles.length}/3)</span>
            <button type="button" onClick={() => fileRef.current?.click()} disabled={keptAttachments.length + newFiles.length >= 3}
              className="inline-flex items-center gap-1 rounded-lg border border-border px-2.5 py-1.5 text-xs text-foreground disabled:opacity-40">
              <Upload size={12}/> Добавить файл
            </button>
            <input ref={fileRef} aria-label="Файлы УЗИ" type="file" multiple accept="application/pdf,image/png,image/jpeg,image/webp,image/gif,.pdf" onChange={handleFiles} className="hidden"/>
          </div>
          {keptAttachments.map(file => <div key={file.id} className="flex items-center justify-between gap-2 rounded-lg bg-muted/50 px-3 py-2 text-xs">
            <span className="min-w-0 truncate">{file.name}</span>
            <button type="button" aria-label={`Убрать файл ${file.name}`} onClick={() => setKeptAttachments(previous => previous.filter(item => item.id !== file.id))}><X size={13}/></button>
          </div>)}
          {newFiles.map((file, index) => <div key={`${file.name}-${index}`} className="flex items-center justify-between gap-2 rounded-lg bg-muted/50 px-3 py-2 text-xs">
            <span className="min-w-0 truncate">{file.name}</span>
            <button type="button" aria-label={`Убрать новый файл ${file.name}`} onClick={() => setNewFiles(previous => previous.filter((_, i) => i !== index))}><X size={13}/></button>
          </div>)}
          <p className="text-[10px] text-muted-foreground">PDF, JPG, PNG, WEBP или GIF; до 15 МБ на файл.</p>
        </div>
        {formError && <p role="alert" className="text-xs text-red-600">{formError}</p>}
        <div className="flex justify-end gap-2">
          <button type="button" onClick={resetForm} className="rounded-lg border border-border px-3 py-2 text-xs">Отмена</button>
          <button type="button" onClick={save} className="rounded-lg bg-primary px-3 py-2 text-xs text-primary-foreground">{editingId ? "Сохранить изменения" : "Сохранить УЗИ"}</button>
        </div>
      </div>}

      {groups.length === 0 ? <div className="rounded-xl border border-dashed border-border p-8 text-center">
        <ImageIcon size={24} className="mx-auto mb-2 text-muted-foreground"/>
        <p className="text-sm text-foreground">Исследований пока нет</p>
        <p className="mt-1 text-xs text-muted-foreground">Добавьте первое УЗИ — его заключение и вложения останутся в вашем архиве.</p>
      </div> : <div className="space-y-4">
        {groups.map(([groupType, items]) => <section key={groupType} className="space-y-2">
          <h3 className="text-sm font-semibold text-foreground">{groupType}</h3>
          {items.map(record => <article key={record.id} data-testid={`ultrasound-record-${record.id}`} id={`medical-source-ultrasound-${record.id}`} className="rounded-xl border border-border bg-card p-4">
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <p className="text-xs text-muted-foreground">{new Date(record.date + "T00:00:00").toLocaleDateString("ru-RU")}</p>
                <p className="mt-1 text-xs font-medium text-foreground">Врач: {record.doctorSurname}</p>
              </div>
              <div className="flex shrink-0 gap-1">
                <button type="button" aria-label={`Изменить УЗИ ${record.type} от ${record.date}`} onClick={() => startEdit(record)} className="rounded p-1.5 text-muted-foreground hover:text-primary"><Pencil size={13}/></button>
                <button type="button" aria-label={`Удалить УЗИ ${record.type} от ${record.date}`} onClick={() => removeRecord(record)} className="rounded p-1.5 text-muted-foreground hover:text-red-600"><Trash2 size={13}/></button>
              </div>
            </div>
            <p className="mt-3 whitespace-pre-wrap break-words text-xs leading-relaxed text-foreground">{record.result}</p>
            {record.attachments.length > 0 && <div className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-3">
              {record.attachments.map(file => {
                const url = objectUrls.get(file.id);
                const isPdf = file.mimeType === "application/pdf" || file.name.toLowerCase().endsWith(".pdf");
                return <a key={file.id} href={url} target="_blank" rel="noreferrer" className="flex min-w-0 items-center gap-2 rounded-lg border border-border p-2 text-xs hover:border-primary/40" aria-label={`Открыть вложение ${file.name}`}>
                  {isPdf ? <FileText size={20} className="shrink-0 text-primary"/> :
                    <img src={url} alt={`Предпросмотр: ${file.name}`} className="h-12 w-16 shrink-0 rounded object-cover"/>}
                  <span className="min-w-0 truncate">{file.name}</span>
                </a>;
              })}
            </div>}
          </article>)}
        </section>)}
      </div>}
    </section>
  );
}
