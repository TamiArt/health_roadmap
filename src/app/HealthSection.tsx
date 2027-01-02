import React, { useEffect, useId, useMemo, useRef, useState } from "react";
import { motion } from "motion/react";
import { ChevronRight, FileText, Image as ImageIcon, Upload, X, Trash2 } from "lucide-react";
import { HEALTH_ROADMAP } from "./healthData";
import { getLabStages } from "./labCatalog";
import type { LifeStage } from "./labCatalog";
import type { Child, DentalRecord, ToothStatus, UploadedResult, LabMeasurement, Section, VaccineStatus } from "./models";
import { createId, validateLabMeasurement, validateLabUpload } from "./shared";
import { formatBloodTypeResult, validateBloodTypeResult } from "./labBloodType";
import { usePersistentState } from "./storage";
import { HealthEventsTab, MonitoringTab } from "./HealthTrackingTabs";
import { LabResultsTab } from "./LabResultsTab";
import type { LabResultEntry } from "./healthRecords";
import { getLabIndicatorSearchTerms, projectLabResults } from "./labResultProjection";
import { LabIndicatorTrend } from "./LabIndicatorTrend";
import { MedicalHistoryTab } from "./MedicalHistoryTab";
import { VaccinesTab } from "./VaccinesTab";
import { handleTabListKeyDown } from "./tabNavigation";
import { UltrasoundTab } from "./UltrasoundTab";
import { BriefIllnessHistory, HereditaryConditions } from "./PersonalMedicalHistoryTabs";

// ─── Lab Tests Tab ────────────────────────────────────────────────────────────

export function LabTestsTab({ stages, defaultGender = "f", storageKey = "labUploads", reportStorageKey = "labResultEntries", onOpenReport, allowGenderSelection = false }: { stages?: LifeStage[]; defaultGender?: "f"|"m"; storageKey?: string; reportStorageKey?: string; onOpenReport?: (id: string) => void; allowGenderSelection?: boolean }) {
  const accordionId = useId();
  const [reports, , reportsReady, reportsError] = usePersistentState<LabResultEntry[]>(reportStorageKey, []);
  const [gender, setGender] = useState<"f"|"m">(defaultGender);
  const [openStage, setOpenStage] = useState<string|null>(null);
  const [uploads, setUploads, uploadsReady, uploadsError, uploadsConflict] = usePersistentState<Record<string, UploadedResult[]>>(storageKey, {});
  // Keep the "Lab" prefix intact: gynecologyLabMeasurements and urologyLabMeasurements
  // are explicit backup/sync keys and must not be silently lower-cased.
  const measurementsKey = storageKey.replace(/Uploads$/, "Measurements");
  const customTestsKey = storageKey.replace(/Uploads$/, "CustomTests");
  const [measurements, setMeasurements, measurementsReady, measurementsError, measurementsConflict] = usePersistentState<Record<string, LabMeasurement[]>>(measurementsKey, {});
  const [customTests, setCustomTests, customTestsReady, customTestsError, customTestsConflict] = usePersistentState<Array<{ id: string; name: string; what: string; frequency: string; gender: "all"|"f"|"m" }>>(customTestsKey, []);
  const [showCustomTestForm, setShowCustomTestForm] = useState(false);
  const [customTestName, setCustomTestName] = useState("");
  const [customTestWhat, setCustomTestWhat] = useState("");
  const [customTestFrequency, setCustomTestFrequency] = useState("По назначению врача");
  const [measurementTestId, setMeasurementTestId] = useState<string | null>(null);
  const [editingMeasurementId, setEditingMeasurementId] = useState<string | null>(null);
  const [measurementDate, setMeasurementDate] = useState(() => {
    const now = new Date();
    return `${now.getFullYear()}-${String(now.getMonth()+1).padStart(2,"0")}-${String(now.getDate()).padStart(2,"0")}`;
  });
  const [measurementValue, setMeasurementValue] = useState("");
  const [measurementUnit, setMeasurementUnit] = useState("");
  const [measurementError, setMeasurementError] = useState<string | null>(null);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState("");
  const fileRef = useRef<HTMLInputElement>(null);
  const pendingId = useRef<string|null>(null);
  const pendingReplace = useRef<{ testId: string; uploadId: string } | null>(null);
  const objectUrls = useMemo(() => {
    const urls = new Map<string, string>();
    Object.values(uploads).flat().forEach(upload => urls.set(upload.id, URL.createObjectURL(upload.blob)));
    return urls;
  }, [uploads]);

  useEffect(() => () => {
    objectUrls.forEach(url => URL.revokeObjectURL(url));
  }, [objectUrls]);
  const baseStages = stages ?? getLabStages();
  const customStage: LifeStage | null = customTests.length ? {
    id: "custom",
    label: "Мои анализы",
    age: "добавлены вами",
    tests: customTests.map(test => ({
      id: test.id,
      conceptId: `custom-${test.id}`,
      name: test.name,
      what: test.what,
      frequency: test.frequency,
      gender: test.gender,
      priority: "i" as const,
    })),
  } : null;
  const allStages = customStage ? [...baseStages, customStage] : baseStages;
  const projected = projectLabResults(allStages, reportsReady && !reportsError ? reports : []);
  const currentDate = new Date();
  const todayIsoDate = `${currentDate.getFullYear()}-${String(currentDate.getMonth()+1).padStart(2,"0")}-${String(currentDate.getDate()).padStart(2,"0")}`;

  function triggerUpload(testId: string) {
    if (!uploadsReady || uploadsError) return;
    pendingId.current = testId;
    fileRef.current?.click();
  }
  function handleFile(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    const id = pendingId.current;
    const replacement = pendingReplace.current;
    pendingId.current = null;
    pendingReplace.current = null;
    if (!file || (!id && !replacement)) { e.target.value = ""; return; }
    const validationError = validateLabUpload(file);
    if (validationError) {
      setUploadError(validationError);
      e.target.value = "";
      return;
    }
    setUploadError(null);
    const result: UploadedResult = {
      id:createId(),
      name:file.name,
      date:new Date().toLocaleDateString("ru-RU"),
      blob:file,
      isPdf:file.name.toLowerCase().endsWith(".pdf"),
    };
    if (replacement) {
      const current = (uploads[replacement.testId] ?? []).find(item => item.id === replacement.uploadId);
      if (!current || !window.confirm("Заменить выбранный документ? Старый файл будет удалён.")) { e.target.value = ""; return; }
      setUploads(prev => ({ ...prev, [replacement.testId]: (prev[replacement.testId] ?? []).map(item => item.id === replacement.uploadId ? result : item) }));
    } else if (id) {
      setUploads(prev => ({ ...prev, [id]:[...(prev[id] ?? []), result] }));
    }
    e.target.value="";
  }

  function saveCustomTest(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!customTestsReady || customTestsError) return;
    const name = customTestName.trim();
    const what = customTestWhat.trim();
    const frequency = customTestFrequency.trim() || "По назначению врача";
    if (!name || name.length > 100 || what.length > 300 || frequency.length > 100) return;
    const record = {
      id: `custom-${createId()}`,
      name,
      what: what || "Добавлено пользователем. Необходимость и интерпретацию обсудите с врачом.",
      frequency,
      // In the general list, the item is visible for either gender. In a
      // specialist list it inherits that list's gender.
      gender: (stages ? defaultGender : "all") as "all"|"f"|"m",
    };
    setCustomTests(previous => [...previous, record]);
    setCustomTestName("");
    setCustomTestWhat("");
    setCustomTestFrequency("По назначению врача");
    setShowCustomTestForm(false);
    setOpenStage("custom");
  }

  function removeCustomTest(testId: string, testName: string) {
    if (!customTests.some(test => test.id === testId) ||
        !window.confirm(`Удалить «${testName}» вместе с его результатами и файлами?`)) return;
    setCustomTests(previous => previous.filter(test => test.id !== testId));
    setMeasurements(previous => { const next = { ...previous }; delete next[testId]; return next; });
    setUploads(previous => { const next = { ...previous }; delete next[testId]; return next; });
    if (measurementTestId === testId) setMeasurementTestId(null);
  }

  function startMeasurement(testId: string, existing?: LabMeasurement) {
    setMeasurementTestId(testId);
    setEditingMeasurementId(existing?.id ?? null);
    setMeasurementValue(existing?.value ?? "");
    setMeasurementUnit(existing?.unit ?? "");
    setMeasurementError(null);
    const now = new Date();
    setMeasurementDate(existing?.date ?? `${now.getFullYear()}-${String(now.getMonth()+1).padStart(2,"0")}-${String(now.getDate()).padStart(2,"0")}`);
  }

  function saveMeasurement(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!measurementTestId || !measurementsReady || measurementsError) return;
    const isBloodType = measurementTestId === "b1";
    const validationError = isBloodType
      ? validateBloodTypeResult(measurementValue, measurementUnit, measurementDate)
      : validateLabMeasurement(measurementValue, measurementDate, measurementUnit);
    if (validationError) { setMeasurementError(validationError); return; }
    const record: LabMeasurement = { id: editingMeasurementId ?? createId(), date: measurementDate, value: measurementValue.trim(), unit: measurementUnit.trim() };
    setMeasurements(prev => ({
      ...prev,
      [measurementTestId]: [
        ...(prev[measurementTestId] ?? []).filter(item => item.id !== record.id),
        record,
      ].sort((a,b) => b.date.localeCompare(a.date)),
    }));
    setMeasurementTestId(null);
    setEditingMeasurementId(null);
    setMeasurementValue("");
    setMeasurementUnit("");
    setMeasurementError(null);
  }

  function removeMeasurement(testId: string, measurementId: string) {
    if (!window.confirm("Удалить это значение анализа?")) return;
    setMeasurements(prev => ({ ...prev, [testId]: (prev[testId] ?? []).filter(item => item.id !== measurementId) }));
  }

  function replaceUpload(testId: string, uploadId: string) {
    if (!uploadsReady || uploadsError) return;
    pendingReplace.current = { testId, uploadId };
    fileRef.current?.click();
  }

  function removeUpload(testId: string, uploadId: string) {
    const upload = (uploads[testId] ?? []).find(item => item.id === uploadId);
    if (!upload || !window.confirm(`Удалить документ «${upload.name}»?`)) return;
    setUploads(prev => ({ ...prev, [testId]:(prev[testId]??[]).filter(item => item.id!==uploadId) }));
  }

  const normalizedSearch = searchQuery.trim().toLocaleLowerCase("ru");
  const visibleStages = allStages.map(stage => ({
    ...stage,
    tests: stage.tests.filter(test => {
      if (test.gender !== "all" && test.gender !== gender) return false;
      if (!normalizedSearch) return true;
      const measurementMatch = (measurements[test.id] ?? []).some(item =>
        [item.value, item.unit, item.date].some(value => value.toLocaleLowerCase("ru").includes(normalizedSearch)));
      const reportMatch = (projected.get(test.id) ?? []).some(item =>
        [item.name, ...getLabIndicatorSearchTerms(item.name), String(item.value), item.unit, item.date, item.reportName].some(value => value.toLocaleLowerCase("ru").includes(normalizedSearch)));
      const uploadMatch = (uploads[test.id] ?? []).some(item =>
        [item.name, item.date].some(value => value.toLocaleLowerCase("ru").includes(normalizedSearch)));
      return [test.name, test.what, test.frequency].some(value => value.toLocaleLowerCase("ru").includes(normalizedSearch)) ||
        measurementMatch || uploadMatch || reportMatch;
    }),
  })).filter(stage => stage.tests.length > 0);
  const total = visibleStages.reduce((n,s) => n + s.tests.length, 0);

  return (
    <div>
      <input ref={fileRef} type="file" aria-label="Загрузить результат анализа" accept="application/pdf,image/png,image/jpeg,image/webp,image/gif,.pdf" className="hidden" onChange={handleFile} />
      {(uploadError || uploadsError || measurementsError || customTestsError) && <p role="alert" className="mb-3 text-xs text-red-600">{uploadError ?? uploadsError ?? measurementsError ?? customTestsError}</p>}
      {reportsError && <p role="alert" className="mb-3 text-xs text-red-600">Не удалось загрузить результаты из истории: {reportsError}</p>}
      {!reportsReady && !reportsError && <p role="status" className="mb-3 text-xs text-muted-foreground">Загружаются результаты из истории…</p>}
      {(uploadsConflict || measurementsConflict || customTestsConflict) && <p role="status" aria-live="polite" className="mb-3 rounded-lg border border-amber-300/60 bg-amber-50 px-3 py-2 text-xs text-amber-900">Данные были изменены в другой вкладке. Загружена последняя сохранённая версия; ваше изменение не сохранено — повторите его.</p>}
      <div className="mb-3">
        <button type="button" onClick={() => setShowCustomTestForm(open => !open)} disabled={!customTestsReady || !!customTestsError}
          className="rounded-lg border border-primary/30 px-3 py-2 text-xs font-medium text-primary hover:bg-primary/5 disabled:opacity-50">
          {showCustomTestForm ? "Отмена" : "+ Добавить свой анализ"}
        </button>
        {showCustomTestForm && (
          <form onSubmit={saveCustomTest} className="mt-2 rounded-xl border border-primary/20 bg-primary/5 p-3 space-y-2">
            <label className="block text-xs text-muted-foreground">Название анализа
              <input aria-label="Название собственного анализа" value={customTestName} onChange={event => setCustomTestName(event.target.value)}
                maxLength={100} required placeholder="Например, генетическое исследование"
                className="mt-1 w-full rounded-lg border border-border bg-card px-3 py-2 text-xs text-foreground"/>
            </label>
            <label className="block text-xs text-muted-foreground">Описание (необязательно)
              <textarea aria-label="Описание собственного анализа" value={customTestWhat} onChange={event => setCustomTestWhat(event.target.value)}
                maxLength={300} rows={2} placeholder="Для чего назначен анализ"
                className="mt-1 w-full rounded-lg border border-border bg-card px-3 py-2 text-xs text-foreground"/>
            </label>
            <label className="block text-xs text-muted-foreground">Когда сдавать (необязательно)
              <input aria-label="Периодичность собственного анализа" value={customTestFrequency} onChange={event => setCustomTestFrequency(event.target.value)}
                maxLength={100} placeholder="По назначению врача"
                className="mt-1 w-full rounded-lg border border-border bg-card px-3 py-2 text-xs text-foreground"/>
            </label>
            <button type="submit" className="rounded-lg bg-primary px-3 py-2 text-xs font-medium text-primary-foreground">Сохранить анализ в список</button>
          </form>
        )}
      </div>
      {(!stages || allowGenderSelection) && (
        <div className="flex items-center justify-between mb-4 flex-wrap gap-3">
          <div className="flex gap-1 p-1 bg-muted rounded-lg">
            <button onClick={() => setGender("f")} className={`px-3 py-1.5 rounded-md text-xs font-medium transition-all ${gender==="f"?"bg-card shadow-sm text-foreground":"text-muted-foreground"}`}>♀ Женщина</button>
            <button onClick={() => setGender("m")} className={`px-3 py-1.5 rounded-md text-xs font-medium transition-all ${gender==="m"?"bg-card shadow-sm text-foreground":"text-muted-foreground"}`}>♂ Мужчина</button>
          </div>
          <div className="flex items-center gap-3">
            <span className="flex items-center gap-1.5 text-[11px]"><span className="inline-block w-2.5 h-2.5 rounded-full bg-rose-500"/><span className="text-muted-foreground">Необходимо</span></span>
            <span className="flex items-center gap-1.5 text-[11px]"><span className="inline-block w-2.5 h-2.5 rounded-full bg-amber-400"/><span className="text-muted-foreground">Желательно</span></span>
            <span className="text-xs text-muted-foreground">{total} анализов</span>
          </div>
        </div>
      )}
      <label className="mb-3 block text-xs text-muted-foreground">Поиск по анализам, показателям и файлам
        <input type="search" value={searchQuery} onChange={event => setSearchQuery(event.target.value)}
          placeholder="Название, результат, единица, дата или документ"
          className="mt-1 w-full rounded-lg border border-border bg-card px-3 py-2 text-xs text-foreground" />
      </label>
      <div className="space-y-2">
        {visibleStages.map(stage => {
          const filtered = stage.tests.filter(t => t.gender==="all"||t.gender===gender);
          if (!filtered.length) return null;
          const isOpen = openStage===stage.id;
          const uploadedCount = filtered.reduce((n,t) => n+(uploads[t.id]?.length??0)+(measurements[t.id]?.length??0)+(projected.get(t.id)?.length??0), 0);
          return (
            <div key={stage.id} data-testid={`lab-stage-${stage.id}`} className={`bg-card rounded-xl border overflow-hidden ${stage.pinned?"border-amber-300/60":stage.current?"border-primary/30":"border-border"}`}>
              <button type="button" aria-expanded={isOpen} aria-controls={`${accordionId}-stage-${stage.id}`} onClick={() => setOpenStage(isOpen?null:stage.id)} className="w-full flex items-center justify-between px-4 py-3.5 hover:bg-muted/30 transition-colors text-left">
                <div className="flex items-center gap-3">
                  <div className={`w-7 h-7 rounded-full flex items-center justify-center text-[10px] font-bold border-2 shrink-0 ${stage.pinned?"bg-amber-100 border-amber-300 text-amber-800":stage.current?"bg-primary border-primary text-primary-foreground":"bg-muted border-border text-muted-foreground"}`} style={{ fontFamily:"'DM Mono', monospace" }}>
                    {stage.pinned?"★":stage.age.slice(0,2)}
                  </div>
                  <div>
                    <div className="flex items-center gap-2">
                      <span className={`text-sm font-semibold ${stage.pinned?"text-amber-800":stage.current?"text-primary":"text-foreground"}`}>{stage.label}</span>
                      <span className="text-xs text-muted-foreground">{stage.age}</span>
                      {stage.current && <span className="text-[10px] bg-primary/10 text-primary px-2 py-0.5 rounded-full font-medium">Сейчас</span>}
                    </div>
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  {uploadedCount>0 && <span className="text-[10px] bg-emerald-100 text-emerald-700 px-2 py-0.5 rounded-full">{uploadedCount} результатов</span>}
                  <span className="text-xs text-muted-foreground" style={{ fontFamily:"'DM Mono', monospace" }}>{filtered.length}</span>
                  <ChevronRight size={13} className={`text-muted-foreground transition-transform ${isOpen?"rotate-90":""}`} />
                </div>
              </button>
              {isOpen && (
                <div id={`${accordionId}-stage-${stage.id}`} className="border-t border-border divide-y divide-border/60">
                  {filtered.map(test => {
                    const ups = uploads[test.id]??[];
                    const values = measurements[test.id]??[];
                    const reportValues = projected.get(test.id) ?? [];
                    const isRec = test.priority === "r";
                    const isIndicated = test.priority === "i";
                    return (
                      <div key={test.id} data-testid={`lab-test-${test.id}`} className="px-4 py-3.5">
                        <div className="flex items-start gap-3">
                          <div className="flex-1 min-w-0">
                            <div className="flex items-center gap-2 flex-wrap">
                              <span className="text-sm font-medium text-foreground">{test.name}</span>
                              {isRec
                                ? <span className="text-[10px] px-1.5 py-0.5 rounded font-semibold bg-amber-100 text-amber-700">желательно</span>
                                : isIndicated
                                  ? <span className="text-[10px] px-1.5 py-0.5 rounded font-semibold bg-slate-100 text-slate-700">по показаниям</span>
                                  : <span className="text-[10px] px-1.5 py-0.5 rounded font-semibold bg-rose-100 text-rose-700">необходимо</span>}
                              {test.gender!=="all" && <span className={`text-[10px] px-1.5 py-0.5 rounded font-semibold ${test.gender==="f"?"bg-pink-100 text-pink-700":"bg-blue-100 text-blue-700"}`}>{test.gender==="f"?"♀":"♂"}</span>}
                            </div>
                            <p className="text-[11px] text-muted-foreground mt-1 leading-relaxed">{test.what}</p>
                            <p className="text-[11px] text-muted-foreground/70 mt-1 italic" style={{ fontFamily:"'DM Mono', monospace" }}>{test.frequency}</p>
                            {(ups.length>0 || values.length>0 || reportValues.length>0) && (
                              <div className="mt-2 space-y-1">
                                {reportValues.map(item => (
                                  <div key={`${item.reportId}:${item.id}`} className="bg-emerald-50/70 rounded-lg px-3 py-2 space-y-1">
                                    <div className="flex flex-wrap items-center justify-between gap-2">
                                      <span className="text-xs font-semibold text-foreground">{item.value}{item.unit ? ` ${item.unit}` : ""}</span>
                                      <span className="text-[10px] text-muted-foreground">{new Date(`${item.date}T00:00:00`).toLocaleDateString("ru-RU")}</span>
                                    </div>
                                    {item.referenceRange && <p className="text-[10px] text-muted-foreground">Референс: {item.referenceRange}</p>}
                                    <div className="text-[10px] text-muted-foreground break-words">
                                      {onOpenReport ? <button type="button" onClick={() => onOpenReport(item.reportId)} className="text-primary underline">Из истории анализов</button> : "Из истории анализов"} · {item.reportName}
                                    </div>
                                  </div>
                                ))}
                                {values.map(item => (
                                  <div key={item.id} id={`medical-source-tests-${item.id}`} className="flex items-center gap-2 bg-emerald-50/70 rounded-lg px-3 py-2">
                                    <span className="text-xs font-semibold text-foreground flex-1 min-w-0">{test.id === "b1" ? formatBloodTypeResult(item.value, item.unit) : <>{item.value}{item.unit ? ` ${item.unit}` : ""}</>}</span>
                                    <span className="text-[10px] text-muted-foreground shrink-0" style={{ fontFamily:"'DM Mono', monospace" }}>{new Date(`${item.date}T00:00:00`).toLocaleDateString("ru-RU")}</span>
                                    <button type="button" aria-label={`Изменить результат от ${item.date}`} onClick={() => startMeasurement(test.id, item)} className="text-[10px] text-primary hover:underline">Изменить</button>
                                    <button type="button" aria-label={`Удалить результат от ${item.date}`} onClick={() => removeMeasurement(test.id, item.id)}><X size={11} className="text-muted-foreground hover:text-foreground"/></button>
                                  </div>
                                ))}
                                {test.id !== "b1" && values.length > 1 && (() => {
                                  const unit = values[0].unit;
                                  const points = values.filter(item => item.unit === unit && Number.isFinite(Number(item.value.replace(",", "."))))
                                    .map(item => ({ date: item.date, value: Number(item.value.replace(",", ".")) }));
                                  return <LabIndicatorTrend name={test.name} unit={unit} points={points} />;
                                })()}
                                {ups.map(r => (
                                  <div key={r.id} id={`medical-source-tests-${r.id}`} className="flex items-center gap-2 bg-primary/5 rounded-lg px-3 py-2">
                                    {r.isPdf?<FileText size={12} className="text-primary shrink-0"/>:<ImageIcon size={12} className="text-primary shrink-0"/>}
                                    <a href={objectUrls.get(r.id)} target="_blank" rel="noreferrer" className="text-xs text-primary hover:underline truncate flex-1">{r.name}</a>
                                    <span className="text-[10px] text-muted-foreground shrink-0" style={{ fontFamily:"'DM Mono', monospace" }}>{r.date}</span>
                                    <button type="button" aria-label={`Заменить файл ${r.name}`} onClick={() => replaceUpload(test.id, r.id)}><Upload size={11} className="text-muted-foreground hover:text-primary"/></button>
                                    <button type="button" aria-label={`Удалить файл ${r.name}`} onClick={() => removeUpload(test.id, r.id)}><X size={11} className="text-muted-foreground hover:text-foreground"/></button>
                                  </div>
                                ))}
                              </div>
                            )}
                          </div>
                          <div className="shrink-0 flex flex-col gap-1.5">
                            {customTests.some(item => item.id === test.id) && <button type="button" onClick={() => removeCustomTest(test.id, test.name)}
                              className="text-[10px] text-red-600 hover:underline">Удалить свой анализ</button>}
                            <button type="button" onClick={() => startMeasurement(test.id)} disabled={!measurementsReady || !!measurementsError} className="flex items-center justify-center gap-1 text-xs px-2 py-1.5 rounded-lg border border-emerald-200 text-emerald-700 hover:bg-emerald-50 transition-all disabled:opacity-50">+ Значение</button>
                            <button type="button" onClick={() => triggerUpload(test.id)} disabled={!uploadsReady || !!uploadsError} className="flex items-center justify-center gap-1 text-xs px-2 py-1.5 rounded-lg border border-border hover:border-primary/50 hover:text-primary text-muted-foreground transition-all disabled:opacity-50">
                              <Upload size={11}/>Файл
                            </button>
                          </div>
                        </div>
                        {measurementTestId === test.id && (
                          <form onSubmit={saveMeasurement} className="mt-3 rounded-lg border border-emerald-200 bg-emerald-50/40 p-3 space-y-2">
                            <p className="text-xs font-semibold text-foreground">{editingMeasurementId ? "Редактирование результата анализа" : "Новый результат анализа"}</p>
                            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                              <label className="text-[11px] text-muted-foreground">Дата анализа
                                <input aria-label="Дата анализа" type="date" max={todayIsoDate} value={measurementDate} onChange={event => setMeasurementDate(event.target.value)} required className="mt-1 w-full min-w-0 text-xs px-2 py-1.5 rounded border border-border bg-card text-foreground"/>
                              </label>
                              {measurementTestId === "b1" ? <>
                                <label className="text-[11px] text-muted-foreground">Группа крови
                                  <select aria-label="Группа крови" value={measurementValue} onChange={event => setMeasurementValue(event.target.value)} required className="mt-1 w-full min-w-0 text-xs px-2 py-1.5 rounded border border-border bg-card text-foreground">
                                    <option value="">Выберите группу</option>
                                    <option value="1">I (1)</option>
                                    <option value="2">II (2)</option>
                                    <option value="3">III (3)</option>
                                    <option value="4">IV (4)</option>
                                  </select>
                                </label>
                                <label className="text-[11px] text-muted-foreground">Резус-фактор
                                  <select aria-label="Резус-фактор" value={measurementUnit} onChange={event => setMeasurementUnit(event.target.value)} required className="mt-1 w-full min-w-0 text-xs px-2 py-1.5 rounded border border-border bg-card text-foreground">
                                    <option value="">Выберите резус-фактор</option>
                                    <option value="положительный">Положительный (+)</option>
                                    <option value="отрицательный">Отрицательный (−)</option>
                                  </select>
                                </label>
                              </> : <>
                                <label className="text-[11px] text-muted-foreground">Значение
                                  <input aria-label="Значение результата" type="text" maxLength={40} value={measurementValue} onChange={event => setMeasurementValue(event.target.value)} placeholder="Например, 5.4" required className="mt-1 w-full min-w-0 text-xs px-2 py-1.5 rounded border border-border bg-card text-foreground"/>
                                </label>
                                <label className="text-[11px] text-muted-foreground">Единицы измерения
                                  <input aria-label="Единицы измерения" type="text" maxLength={20} value={measurementUnit} onChange={event => setMeasurementUnit(event.target.value)} placeholder="ммоль/л" className="mt-1 w-full min-w-0 text-xs px-2 py-1.5 rounded border border-border bg-card text-foreground"/>
                                </label>
                              </>}
                            </div>
                            {measurementError && <p role="alert" className="text-xs text-red-600">{measurementError}</p>}
                            <div className="flex justify-end gap-2">
                              <button type="button" onClick={() => { setMeasurementTestId(null); setEditingMeasurementId(null); setMeasurementError(null); }} className="text-xs px-3 py-1.5 rounded border border-border text-muted-foreground">Отмена</button>
                              <button type="submit" className="text-xs px-3 py-1.5 rounded bg-primary text-primary-foreground">{editingMeasurementId ? "Сохранить изменения" : "Сохранить результат"}</button>
                            </div>
                          </form>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}

// ─── Vaccines Tab ─────────────────────────────────────────────────────────────

// ─── Dental Tab ───────────────────────────────────────────────────────────────

const TOOTH_STATUS_CFG: Record<ToothStatus, { label:string; bg:string; text:string; fill:string }> = {
  healthy:   { label:"Здоров",        bg:"bg-emerald-500", text:"text-white",     fill:"#10b981" },
  caries:    { label:"Кариес",        bg:"bg-red-500",     text:"text-white",     fill:"#ef4444" },
  filled:    { label:"Пломба",        bg:"bg-blue-500",    text:"text-white",     fill:"#3b82f6" },
  crown:     { label:"Коронка",       bg:"bg-amber-400",   text:"text-white",     fill:"#fbbf24" },
  implant:   { label:"Имплант",       bg:"bg-violet-500",  text:"text-white",     fill:"#8b5cf6" },
  extracted: { label:"Удалён",        bg:"bg-slate-300",   text:"text-slate-600", fill:"#cbd5e1" },
  treatment: { label:"Нужно лечение", bg:"bg-orange-500",  text:"text-white",     fill:"#f97316" },
};

function toothLabel(n: number) {
  const pos=n%10, quad=Math.floor(n/10);
  const side=(quad===1||quad===4)?"правый":"левый";
  const jaw=quad<=2?"верхний":"нижний";
  const type=pos===8?"зуб мудрости":pos>=6?"моляр":pos>=4?"премоляр":pos===3?"клык":"резец";
  return `Зуб ${n} — ${jaw} ${side} ${type}`;
}

export function DentalTab({
  data, onChange,
}: {
  data: Record<number, DentalRecord>;
  onChange: (d: Record<number, DentalRecord>) => void;
}) {
  const [selected, setSelected] = useState<number|null>(null);
  const [note, setNote] = useState("");
  const UPPER=[18,17,16,15,14,13,12,11,21,22,23,24,25,26,27,28];
  const LOWER=[48,47,46,45,44,43,42,41,31,32,33,34,35,36,37,38];
  const pick = (n: number) => { setSelected(n); setNote(data[n]?.note??""); };
  const setStatus = (n: number, s: ToothStatus) => onChange({ ...data, [n]:{ status:s, note:data[n]?.note??"" } });
  const saveNote = () => { if (!selected) return; onChange({ ...data, [selected]:{ status:data[selected]?.status??"healthy", note } }); };
  const removeToothRecord = () => { if (!selected || !data[selected]) return; if (!window.confirm(`Удалить всю запись о зубе ${selected}?`)) return; const next = { ...data }; delete next[selected]; onChange(next); setNote(""); };

  function ToothCell({ n, upper }: { n:number; upper:boolean }) {
    const t=data[n]; const cfg=t?TOOTH_STATUS_CFG[t.status]:null; const isSel=selected===n;
    return (
      <button type="button" id={`medical-source-dental-${n}`} onClick={() => pick(n)} title={toothLabel(n)} aria-label={`${toothLabel(n)}${t ? `, статус: ${TOOTH_STATUS_CFG[t.status].label}` : ", статус не указан"}`} aria-pressed={isSel} style={{ flexDirection:upper?"column-reverse":"column" }} className="flex flex-col items-center gap-0.5 rounded focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2">
        <div className={`h-6 w-4 flex items-center justify-center border-2 transition-all text-[8px] font-bold sm:h-8 sm:w-6 ${upper?"rounded-t-lg rounded-b-sm":"rounded-b-lg rounded-t-sm"} ${isSel?"ring-2 ring-offset-1 ring-primary border-primary":cfg?"border-transparent":"border-border"}`}
          style={{ backgroundColor:cfg?cfg.fill:"#f1f5f9", color:cfg?(t?.status==="extracted"?"#64748b":"#fff"):"#94a3b8" }}>
          {n%10}
        </div>
        <div className="w-1 h-2 rounded-full opacity-50" style={{ backgroundColor:cfg?cfg.fill:"#cbd5e1" }}/>
      </button>
    );
  }

  const selData = selected?data[selected]:null;
  return (
    <div>
      <div className="flex flex-wrap gap-1.5 mb-4">
        {(Object.keys(TOOTH_STATUS_CFG) as ToothStatus[]).map(s => {
          const c=TOOTH_STATUS_CFG[s];
          return <span key={s} className={`text-[10px] px-2 py-0.5 rounded-full font-medium ${c.bg} ${c.text}`}>{c.label}</span>;
        })}
      </div>
      <div className="bg-card border border-border rounded-xl p-4 mb-4">
        <p className="text-[10px] text-muted-foreground text-center uppercase tracking-widest mb-3">Верхняя челюсть (FDI)</p>
        <div className="flex justify-center">
          <div className="flex gap-0 sm:gap-0.5">{UPPER.slice(0,8).map(n=><ToothCell key={n} n={n} upper={true}/>)}</div>
          <div className="w-0 sm:w-3"/>
          <div className="flex gap-0 sm:gap-0.5">{UPPER.slice(8).map(n=><ToothCell key={n} n={n} upper={true}/>)}</div>
        </div>
        <div className="my-3 flex items-center gap-2">
          <div className="flex-1 border-t border-dashed border-border"/>
          <span className="text-[9px] text-muted-foreground whitespace-nowrap">линия смыкания</span>
          <div className="flex-1 border-t border-dashed border-border"/>
        </div>
        <div className="flex justify-center">
          <div className="flex gap-0 sm:gap-0.5">{LOWER.slice(0,8).map(n=><ToothCell key={n} n={n} upper={false}/>)}</div>
          <div className="w-0 sm:w-3"/>
          <div className="flex gap-0 sm:gap-0.5">{LOWER.slice(8).map(n=><ToothCell key={n} n={n} upper={false}/>)}</div>
        </div>
        <p className="text-[10px] text-muted-foreground text-center uppercase tracking-widest mt-3">Нижняя челюсть (FDI)</p>
      </div>
      {selected ? (
        <div className="bg-card border border-border rounded-xl p-4">
          <p className="text-sm font-semibold text-foreground mb-2">{toothLabel(selected)}</p>
          <div className="flex flex-wrap gap-1.5 mb-3">
            {(Object.keys(TOOTH_STATUS_CFG) as ToothStatus[]).map(s => {
              const c=TOOTH_STATUS_CFG[s];
              return <button key={s} type="button" aria-pressed={selData?.status===s} onClick={() => setStatus(selected,s)} className={`px-2.5 py-1.5 rounded-lg text-xs font-medium transition-all ${selData?.status===s?`${c.bg} ${c.text}`:"bg-muted text-muted-foreground hover:bg-muted/80"}`}>{c.label}</button>;
            })}
          </div>
          <textarea aria-label="Заметки о зубе" maxLength={1000} value={note} onChange={e=>setNote(e.target.value)} onBlur={saveNote} placeholder="Заметки: дата, врач, жалобы..." rows={2}
            className="w-full text-xs p-3 rounded-lg border border-border bg-muted/30 text-foreground resize-none focus:outline-none focus:border-primary/50 placeholder:text-muted-foreground/60"
          />
          {data[selected] && <button type="button" onClick={removeToothRecord} className="mt-2 inline-flex items-center gap-1 rounded-lg border border-red-200 px-3 py-1.5 text-xs text-red-700 hover:bg-red-50"><Trash2 size={12}/> Удалить запись о зубе</button>}
        </div>
      ) : (
        <div className="text-center text-xs text-muted-foreground py-5 bg-card border border-dashed border-border rounded-xl">
          Нажмите на зуб для просмотра и редактирования
        </div>
      )}
    </div>
  );
}

// ─── Health Section ───────────────────────────────────────────────────────────

export function HealthSection({
  vaccineStatuses, setVaccineStatuses, onNavigate, children = [], initialTab = "tests", profileAge,
}: {
  vaccineStatuses: Record<string, VaccineStatus>;
  setVaccineStatuses: (v: Record<string, VaccineStatus>) => void;
  onNavigate?: (section: Section) => void;
  children?: Child[];
  initialTab?: "roadmap" | "history" | "tests" | "monitoring" | "ultrasound";
  profileAge?: number;
}) {
  const [tab, setTab] = useState<"roadmap"|"gynecology"|"urology"|"tests"|"ultrasound"|"vaccines"|"dental"|"events"|"monitoring"|"history"|"brief-history"|"hereditary">(initialTab);
  useEffect(() => setTab(initialTab), [initialTab]);
  const tabsId = useId();
  const tabs = [["roadmap","Профилактика"],["gynecology","Гинеколог"],["urology","Уролог"],["tests","Анализы"],["ultrasound","УЗИ"],["vaccines","Прививки"],["dental","Стоматолог"],["events","События"],["monitoring","На контроле"],["history","История"],["brief-history","Краткая история болезни"],["hereditary","Наследственные заболевания"]] as const;
  const [openIdx, setOpenIdx] = useState<number|null>(null);
  const [toothData, setToothData, toothDataReady, toothDataError, toothDataConflict] = usePersistentState<Record<number,{status:ToothStatus;note:string}>>("adultToothData", {});
  const [roadmapDone, setRoadmapDone, roadmapReady, roadmapError, roadmapConflict] = usePersistentState<Record<string, boolean>>("preventiveChecklist", {});
  const ageStageStart: Record<string, number> = { base: 0, newborn: 0, early_child: 1, school: 6, reproductive: 17, young_adult: 17, adult: 30, thrombosis: 20, iron_deficit: 15, autoimmune: 0, gynecology: 20, urology: 45 };
  const ageStages = profileAge === undefined ? getLabStages() : getLabStages().filter(stage => (ageStageStart[stage.id] ?? 0) <= profileAge)
    .map(stage => ({ ...stage, current: stage.id === "newborn" ? profileAge < 1 : stage.id === "early_child" ? profileAge >= 1 && profileAge < 6 : stage.id === "school" ? profileAge >= 6 && profileAge < 17 : stage.id === "young_adult" ? profileAge >= 17 && profileAge < 30 : stage.id === "adult" ? profileAge >= 30 && profileAge <= 45 : false }));

  if (!toothDataReady || !roadmapReady) return <div className="p-8 text-sm text-muted-foreground">Загрузка медицинских записей…</div>;
  if (toothDataError || roadmapError) return <div role="alert" className="p-8 text-sm text-red-600">{toothDataError ?? roadmapError}</div>;

  function openLabReport(id: string) {
    setTab("history");
    window.setTimeout(() => document.getElementById(`medical-source-tests-${id}`)?.scrollIntoView({ behavior: "smooth", block: "center" }), 0);
  }

  return (
    <div className="mx-auto w-full max-w-xl p-4 sm:p-8">
      <h1 className="text-2xl font-bold text-foreground mb-1" style={{ fontFamily:"'Playfair Display', serif" }}>Навигатор здоровья</h1>
      <p className="text-sm text-muted-foreground mb-5">Профилактика и медицинская история</p>
      <div role="tablist" aria-label="Разделы навигатора здоровья" aria-orientation="horizontal" className="flex flex-wrap gap-1 bg-muted p-1 rounded-lg mb-7">
        {tabs.map(([id,label]) => (
          <button key={id} id={`${tabsId}-tab-${id}`} type="button" role="tab" aria-selected={tab===id} aria-controls={`${tabsId}-panel-${id}`} tabIndex={tab===id ? 0 : -1} onKeyDown={handleTabListKeyDown} onClick={() => setTab(id)} className={`flex-1 min-w-[88px] py-1.5 text-xs rounded-md transition-all font-medium ${tab===id?"bg-card shadow-sm text-foreground":"text-muted-foreground hover:text-foreground"}`}>{label}</button>
        ))}
      </div>

      <div id={`${tabsId}-panel-roadmap`} role="tabpanel" aria-labelledby={`${tabsId}-tab-roadmap`} hidden={tab !== "roadmap"}>
        <div className="mb-8 rounded-xl border border-primary/15 bg-primary/5 p-4 text-xs leading-relaxed text-muted-foreground">
          Справочные ориентиры по возрастным этапам. Это не персональный медицинский план: актуальные обследования и сроки лучше согласовать с лечащим врачом.
        </div>
        <div className="mb-3 space-y-2">
          {roadmapConflict && <p role="status" className="rounded-lg border border-amber-300/60 bg-amber-50 px-3 py-2 text-xs text-amber-900">Чек-лист изменён в другой вкладке. Загружена последняя сохранённая версия.</p>}
          <p className="text-[11px] text-muted-foreground">Отмечайте выполненные пункты галочкой. Статусы сохраняются автоматически и синхронизируются вместе с медицинскими данными аккаунта.</p>
        </div>
        <div className="relative pl-4">
          <div className="absolute left-4 top-4 bottom-4 w-px bg-border"/>
          <div className="space-y-3">
            {HEALTH_ROADMAP.map((cp, idx) => {
              const isOpen=openIdx===idx;
              const doneCount=cp.checks.filter(check=>roadmapDone[check.id] === true).length;
              const allDone=doneCount===cp.checks.length;
              return (
                <div key={cp.age} className="relative pl-8">
                  <div className={`absolute left-0 top-3.5 -translate-x-1/2 w-8 h-8 rounded-full flex items-center justify-center text-[11px] font-bold border-2 z-10 ${cp.current?"bg-primary border-primary text-primary-foreground shadow-md":allDone?"bg-emerald-500 border-emerald-400 text-white":"bg-card border-border text-muted-foreground"}`} style={{ fontFamily:"'DM Mono', monospace" }}>{cp.age}</div>
                  <button onClick={() => setOpenIdx(isOpen?null:idx)} className="w-full text-left bg-card border border-border rounded-xl p-3.5 hover:border-primary/30 transition-colors">
                    <div className="flex items-center justify-between">
                      <div className="flex items-center gap-2">
                        <span className={`text-sm font-semibold ${cp.current?"text-primary":"text-foreground"}`}>{cp.label}</span>
                        {cp.current && <span className="text-[10px] bg-primary/10 text-primary px-2 py-0.5 rounded-full font-medium">Сейчас</span>}
                      </div>
                      <div className="flex items-center gap-2">
                        <span className="text-xs text-muted-foreground" style={{ fontFamily:"'DM Mono', monospace" }}>{doneCount}/{cp.checks.length}</span>
                        <ChevronRight size={13} className={`text-muted-foreground transition-transform ${isOpen?"rotate-90":""}`}/>
                      </div>
                    </div>
                  </button>
                  {isOpen && (
                    <motion.div initial={{ opacity:0, y:-6 }} animate={{ opacity:1, y:0 }} className="mt-2 space-y-2">
                      {cp.checks.map(check => {
                        const isDone = roadmapDone[check.id] === true;
                        return (
                          <div key={check.id} className="bg-muted/50 rounded-lg p-3 border border-border/50">
                            <label className="flex items-start gap-3 cursor-pointer">
                              <input type="checkbox" checked={isDone} onChange={event => setRoadmapDone(previous => ({ ...previous, [check.id]: event.target.checked }))} aria-label={`${check.name}: выполнено`} className="mt-0.5 h-4 w-4 shrink-0 accent-emerald-600"/>
                              <span className="min-w-0">
                                <span className={`block text-xs ${isDone?"line-through text-muted-foreground":"text-foreground font-medium"}`}>{check.name}</span>
                                <span className="mt-0.5 block text-[11px] leading-relaxed text-muted-foreground">{check.reason}</span>
                                <span className={`mt-1 block text-[10px] font-medium ${isDone?"text-emerald-700":"text-muted-foreground"}`}>{isDone ? "Выполнено" : "Не выполнено"}</span>
                              </span>
                            </label>
                            {check.source && <a href={check.source} target="_blank" rel="noreferrer" className="ml-7 mt-1 inline-block text-[10px] font-medium text-primary underline underline-offset-2">Открыть рекомендации и источник</a>}
                          </div>
                        );
                      })}
                    </motion.div>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      </div>
      <div id={`${tabsId}-panel-gynecology`} role="tabpanel" aria-labelledby={`${tabsId}-tab-gynecology`} hidden={tab !== "gynecology"}>
        <div className="mb-4 rounded-xl border border-pink-200 bg-pink-50/60 p-4 text-xs leading-relaxed text-muted-foreground">Осмотр акушера-гинеколога предусмотрен в российском порядке профилактического осмотра ежегодно с 18 лет. Цитология добавлена в личный план с 20 лет по вашему запросу; в официальных программах возраст начала может отличаться. УЗИ и гормональные панели не являются обязательными ежегодными анализами для всех. <a href="https://www.kormed.ru/npa-garant/415374367/" target="_blank" rel="noreferrer" className="underline text-primary">Порядок диспансеризации РФ · 2026</a></div>
        <LabTestsTab stages={getLabStages(["gynecology"])} defaultGender="f" storageKey="gynecologyLabUploads" onOpenReport={openLabReport}/>
      </div>
      <div id={`${tabsId}-panel-urology`} role="tabpanel" aria-labelledby={`${tabsId}-tab-urology`} hidden={tab !== "urology"}>
        <div className="mb-4 rounded-xl border border-blue-200 bg-blue-50/60 p-4 text-xs leading-relaxed text-muted-foreground">Консультация уролога нужна при симптомах, проблемах мочеполовой системы, вопросах фертильности или индивидуальных факторах риска; обязательный ежегодный осмотр каждого бессимптомного мужчины не подразумевается. ПСА вынесен отдельно с возрастными точками 45, 50, 55, 60 и 64 года по российскому порядку 2026 года. <a href="https://www.kormed.ru/npa-garant/415374367/" target="_blank" rel="noreferrer" className="underline text-primary">Порядок диспансеризации РФ · 2026</a></div>
        <LabTestsTab stages={getLabStages(["urology"])} defaultGender="m" storageKey="urologyLabUploads" onOpenReport={openLabReport}/>
      </div>
      <div id={`${tabsId}-panel-tests`} role="tabpanel" aria-labelledby={`${tabsId}-tab-tests`} hidden={tab !== "tests"}>
        {profileAge !== undefined && <p className="mb-3 rounded-xl border border-primary/15 bg-primary/5 p-3 text-xs leading-relaxed text-muted-foreground">Возраст профиля: <strong>{profileAge} лет</strong>. Показаны этапы от рождения до текущего возраста; уже внесённые результаты и документы остаются в карточках. Это ориентир для обсуждения профилактики с врачом, а не список обязательных анализов для каждого человека.</p>}
        <LabTestsTab stages={ageStages} allowGenderSelection onOpenReport={openLabReport}/>
      </div>
      <div id={`${tabsId}-panel-ultrasound`} role="tabpanel" aria-labelledby={`${tabsId}-tab-ultrasound`} hidden={tab !== "ultrasound"}><UltrasoundTab/></div>
      <div id={`${tabsId}-panel-vaccines`} role="tabpanel" aria-labelledby={`${tabsId}-tab-vaccines`} hidden={tab !== "vaccines"}><VaccinesTab statuses={vaccineStatuses} setStatuses={setVaccineStatuses}/></div>
      <div id={`${tabsId}-panel-dental`} role="tabpanel" aria-labelledby={`${tabsId}-tab-dental`} hidden={tab !== "dental"}>{toothDataConflict && <p role="status" className="mb-3 rounded-lg border border-amber-300/60 bg-amber-50 px-3 py-2 text-xs text-amber-900">Стоматологические записи изменены в другой вкладке. Загружена последняя сохранённая версия.</p>}<DentalTab data={toothData} onChange={setToothData}/></div>
      <div id={`${tabsId}-panel-events`} role="tabpanel" aria-labelledby={`${tabsId}-tab-events`} hidden={tab !== "events"}><HealthEventsTab/></div>
      <div id={`${tabsId}-panel-monitoring`} role="tabpanel" aria-labelledby={`${tabsId}-tab-monitoring`} hidden={tab !== "monitoring"}><MonitoringTab/></div>
      <div id={`${tabsId}-panel-history`} role="tabpanel" aria-labelledby={`${tabsId}-tab-history`} hidden={tab !== "history"}><MedicalHistoryTab otherProfiles={children} onOpenSource={(source, sourceProfileId) => { const target = `medical-source-${source.section}-${source.recordId}`; if (sourceProfileId !== "adult") { onNavigate?.("family"); window.setTimeout(() => window.dispatchEvent(new CustomEvent("life-maps:open-child-history-source", { detail: { childId: sourceProfileId, source } })), 500); return; } if (source.section === "family") onNavigate?.("family"); else setTab(source.section); window.setTimeout(() => document.getElementById(target)?.scrollIntoView({ behavior: "smooth", block: "center" }), source.section === "family" ? 500 : 0); }}/><div className="mt-6"><LabResultsTab/></div></div>
      <div id={`${tabsId}-panel-brief-history`} role="tabpanel" aria-labelledby={`${tabsId}-tab-brief-history`} hidden={tab !== "brief-history"}><BriefIllnessHistory/></div>
      <div id={`${tabsId}-panel-hereditary`} role="tabpanel" aria-labelledby={`${tabsId}-tab-hereditary`} hidden={tab !== "hereditary"}><HereditaryConditions/></div>
    </div>
  );
}
