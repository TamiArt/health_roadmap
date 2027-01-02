import { useEffect, useId, useMemo, useRef, useState } from "react";
import { deleteChildHealthRecords, usePersistentState } from "./storage";
import { motion } from "motion/react";
import { ArrowLeft, Baby, Heart, Plus } from "lucide-react";
import { FAMILY_EVENTS_INIT, FAMILY_MEMBERS_INIT } from "./familyData";
import type { Child, DentalRecord, VaccineStatus } from "./models";
import { CURRENT_YEAR, childAgeStages, childAgeVaccines, createId, isValidRequiredText, parseBoundedInteger, DelBtn, EditToggle, INP } from "./shared";
import { DentalTab, LabTestsTab } from "./HealthSection";
import { UltrasoundTab } from "./UltrasoundTab";
import { VaccinesTab } from "./VaccinesTab";
import { HealthEventsTab, MonitoringTab, ReminderPermission } from "./HealthTrackingTabs";
import { LabResultsTab } from "./LabResultsTab";
import { MedicalHistoryTab } from "./MedicalHistoryTab";
import type { MedicalHistorySource } from "./medicalHistoryModel";
import { useBrowserReminders } from "./useBrowserReminders";
import { isIsoDate, type FamilyDate } from "./healthRecords";
import { handleTabListKeyDown } from "./tabNavigation";
import { AdultHealthView } from "./AdultHealthView";
import { BriefIllnessHistory, HereditaryConditions } from "./PersonalMedicalHistoryTabs";

// ─── Child Health View ────────────────────────────────────────────────────────

function ChildHealthView({ child, onBack, initialSource }: { child:Child; onBack:()=>void; initialSource?: { childId: string; source: MedicalHistorySource } | null }) {
  const age = CURRENT_YEAR - child.birthYear;
  const [tab, setTab] = useState<"tests"|"vaccines"|"dental"|"history"|"events"|"monitoring"|"ultrasound"|"brief-history"|"hereditary">(() => initialSource?.source.key.endsWith("labResultEntries") ? "history" : initialSource && initialSource.source.section !== "family" ? initialSource.source.section : "tests");
  useEffect(() => {
    if (!initialSource) return;
    setTab(initialSource.source.key.endsWith("labResultEntries") ? "history" : initialSource.source.section !== "family" ? initialSource.source.section : "tests");
    const target = `medical-source-${initialSource.source.section}-${initialSource.source.recordId}`;
    window.setTimeout(() => document.getElementById(target)?.scrollIntoView({ behavior: "smooth", block: "center" }), 100);
  }, [initialSource]);
  const tabsId = useId();
  const [vaccineStatuses, setVaccineStatuses, vaccineReady, vaccineError] = usePersistentState<Record<string,VaccineStatus>>(
    `childHealth:${child.id}:vaccineStatuses`,
    Object.fromEntries(childAgeVaccines(age).map(v => [v.id, v.status]))
  );
  const [toothData, setToothData, toothReady, toothError, toothConflict] = usePersistentState<Record<number,DentalRecord>>(
    `childHealth:${child.id}:toothData`,
    {}
  );
  const stages = childAgeStages(age);
  const agePeriod = age<1?"Новорождённый":age<6?"Дошкольник":age<18?"Школьник":"Взрослый";

  const tabs: Array<["tests"|"vaccines"|"dental"|"history"|"events"|"monitoring"|"ultrasound"|"brief-history"|"hereditary", string]> = [["tests","Анализы"],["vaccines","Прививки"],["history","История"],["events","События"],["monitoring","На контроле"]];
  if (age>=5) tabs.push(["dental","Стоматолог"]);
  tabs.push(["ultrasound","УЗИ"], ["brief-history","Краткая история болезни"], ["hereditary","Наследственные заболевания"]);

  if (!vaccineReady || !toothReady) return <div role="status" aria-live="polite" aria-busy="true" className="p-8 text-sm text-muted-foreground">Загрузка данных профиля…</div>;
  if (vaccineError || toothError) return <div role="alert" className="p-8 text-sm text-red-600">{vaccineError ?? toothError}</div>;

  return (
    <div className="mx-auto w-full max-w-xl p-4 sm:p-8" onKeyDown={event => { if (event.key === "Escape") { event.preventDefault(); onBack(); } }}>
      <button type="button" autoFocus aria-label="Вернуться к семье" onClick={onBack} className="flex items-center gap-2 text-xs text-muted-foreground hover:text-foreground mb-5 transition-colors">
        <ArrowLeft size={13}/> Вернуться к семье
      </button>
      <div className="flex items-center gap-4 mb-6">
        <div className="w-14 h-14 rounded-2xl bg-primary/10 flex items-center justify-center text-3xl">{child.emoji}</div>
        <div>
          <h1 className="text-xl font-bold text-foreground" style={{ fontFamily:"'Playfair Display', serif" }}>{child.name}</h1>
          <p className="text-sm text-muted-foreground">{age} {age===1?"год":age<5?"года":"лет"} · {child.birthYear} г.р.</p>
          <span className="inline-block mt-1 text-[11px] bg-primary/10 text-primary px-2 py-0.5 rounded-full font-medium">{agePeriod}</span>
        </div>
      </div>
      <div role="tablist" aria-label="Разделы здоровья ребёнка" aria-orientation="horizontal" className="flex flex-wrap gap-1 bg-muted p-1 rounded-lg mb-6">
        {tabs.map(([id,label]) => (
          <button key={id} id={`${tabsId}-tab-${id}`} type="button" role="tab" aria-selected={tab===id} aria-controls={`${tabsId}-panel-${id}`} tabIndex={tab===id ? 0 : -1} onKeyDown={handleTabListKeyDown} onClick={() => setTab(id)} className={`flex-1 min-w-[88px] py-1.5 text-xs rounded-md transition-all font-medium ${tab===id?"bg-card shadow-sm text-foreground":"text-muted-foreground hover:text-foreground"}`}>{label}</button>
        ))}
      </div>
      <div id={`${tabsId}-panel-tests`} role="tabpanel" aria-labelledby={`${tabsId}-tab-tests`} hidden={tab !== "tests"}><LabTestsTab stages={stages} defaultGender={child.gender ?? "f"} allowGenderSelection storageKey={`childHealth:${child.id}:labUploads`} reportStorageKey={`childHealth:${child.id}:labResultEntries`} onOpenReport={id => { setTab("history"); window.setTimeout(() => document.getElementById(`medical-source-tests-${id}`)?.scrollIntoView({ behavior: "smooth", block: "center" }), 0); }}/></div>
      <div id={`${tabsId}-panel-vaccines`} role="tabpanel" aria-labelledby={`${tabsId}-tab-vaccines`} hidden={tab !== "vaccines"}><VaccinesTab statuses={vaccineStatuses} setStatuses={setVaccineStatuses} filterAge={age} recordsStorageKey={`childHealth:${child.id}:vaccineRecords`}/></div>
      {age>=5 && <div id={`${tabsId}-panel-dental`} role="tabpanel" aria-labelledby={`${tabsId}-tab-dental`} hidden={tab !== "dental"}>{toothConflict && <p role="status" className="mb-3 rounded-lg border border-amber-300/60 bg-amber-50 px-3 py-2 text-xs text-amber-900">Стоматологические записи изменены в другой вкладке. Загружена последняя сохранённая версия.</p>}<DentalTab data={toothData} onChange={setToothData}/></div>}
      <div id={`${tabsId}-panel-ultrasound`} role="tabpanel" aria-labelledby={`${tabsId}-tab-ultrasound`} hidden={tab !== "ultrasound"}><UltrasoundTab storageKey={`childHealth:${child.id}:ultrasoundRecords`}/></div>
      <div id={`${tabsId}-panel-history`} role="tabpanel" aria-labelledby={`${tabsId}-tab-history`} hidden={tab !== "history"}><MedicalHistoryTab storagePrefix={`childHealth:${child.id}:`} profileId={child.id} profileLabel={child.name} onOpenSource={source => { setTab(source.section === "family" ? "history" : source.section); const target = `medical-source-${source.section}-${source.recordId}`; window.setTimeout(() => document.getElementById(target)?.scrollIntoView({ behavior: "smooth", block: "center" }), 0); }}/><div className="mt-6"><LabResultsTab storageKey={`childHealth:${child.id}:labResultEntries`}/></div></div>
      <div id={`${tabsId}-panel-events`} role="tabpanel" aria-labelledby={`${tabsId}-tab-events`} hidden={tab !== "events"}><HealthEventsTab storageKey={`childHealth:${child.id}:healthEvents`}/></div>
      <div id={`${tabsId}-panel-monitoring`} role="tabpanel" aria-labelledby={`${tabsId}-tab-monitoring`} hidden={tab !== "monitoring"}><MonitoringTab storageKey={`childHealth:${child.id}:healthMonitoring`}/></div>
      <div id={`${tabsId}-panel-brief-history`} role="tabpanel" aria-labelledby={`${tabsId}-tab-brief-history`} hidden={tab !== "brief-history"}><BriefIllnessHistory storageKey={`childHealth:${child.id}:illnessHistory`}/></div>
      <div id={`${tabsId}-panel-hereditary`} role="tabpanel" aria-labelledby={`${tabsId}-tab-hereditary`} hidden={tab !== "hereditary"}><HereditaryConditions storageKey={`childHealth:${child.id}:hereditaryConditions`}/></div>
    </div>
  );
}

// ─── Family Section ───────────────────────────────────────────────────────────

export function FamilySection() {
  const [members, setMembers, membersReady, membersError] = usePersistentState("familyMembers", FAMILY_MEMBERS_INIT);
  const [children, setChildren, childrenReady, childrenError] = usePersistentState<Child[]>("children", []);
  const [events, setEvents, eventsReady, eventsError] = usePersistentState<FamilyDate[]>("familyEvents", FAMILY_EVENTS_INIT.map(event => ({ ...event, recurringYearly: false, reminder: { enabled: false, leadDays: 1, time: "09:00" } })));
  const [editMode, setEditMode] = useState(false);
  const [viewingChild, setViewingChild] = useState<Child|null>(null);
  const [viewingAdult, setViewingAdult] = useState<import("./models").FamilyMember|null>(null);
  const [pendingChildSource, setPendingChildSource] = useState<{ childId: string; source: MedicalHistorySource } | null>(null);
  useEffect(() => {
    const handleSourceRequest = (event: Event) => {
      const request = (event as CustomEvent<{ childId: string; source: MedicalHistorySource }>).detail;
      const child = children.find(item => item.id === request.childId);
      if (child) { setPendingChildSource(request); setViewingChild(child); }
    };
    window.addEventListener("life-maps:open-child-history-source", handleSourceRequest);
    return () => window.removeEventListener("life-maps:open-child-history-source", handleSourceRequest);
  }, [children]);
  const childProfileTriggerRef = useRef<HTMLButtonElement>(null);
  const wasViewingChildRef = useRef(false);
  useEffect(() => {
    if (wasViewingChildRef.current && !viewingChild) childProfileTriggerRef.current?.focus();
    wasViewingChildRef.current = !!viewingChild;
  }, [viewingChild]);
  const [showAddMember, setShowAddMember] = useState(false);
  const [showAddChild, setShowAddChild] = useState(false);
  const [showAddEvent, setShowAddEvent] = useState(false);
  const [mForm, setMForm] = useState({ name:"", relation:"", age:"", emoji:"👤", gender:"f" as "f"|"m" });
  const [cForm, setCForm] = useState({ name:"", birthYear:"", emoji:"👶", gender:"f" as "f"|"m" });
  const [eForm, setEForm] = useState({ date:"", title:"", emoji:"📅", recurringYearly:true, reminderEnabled:true, leadDays:"1", time:"09:00" });
  const [notificationSettings, setNotificationSettings, notificationSettingsReady] = usePersistentState<{ enabled: boolean }>("notificationSettings", { enabled: false });
  const familyReminders = useMemo(() => events.map(event => ({ id:event.id, title:event.title, notificationTitle:"Памятная дата", date:event.date, enabled:event.reminder?.enabled ?? false, leadDays:event.reminder?.leadDays ?? 0, time:event.reminder?.time ?? "09:00", recurringYearly:event.recurringYearly ?? false })), [events]);
  useBrowserReminders(familyReminders, notificationSettings.enabled);
  const [formError, setFormError] = useState<string | null>(null);
  const [childDeleteError, setChildDeleteError] = useState<string | null>(null);

  if (!membersReady || !childrenReady || !eventsReady || !notificationSettingsReady) return <div role="status" aria-live="polite" aria-busy="true" className="p-8 text-sm text-muted-foreground">Загрузка семейных данных…</div>;
  if (membersError || childrenError || eventsError) return <div role="alert" className="p-8 text-sm text-red-600">{membersError ?? childrenError ?? eventsError}</div>;

  function addMember() {
    const name = mForm.name.trim();
    const age = mForm.age.trim() ? parseBoundedInteger(mForm.age, 0, 120) : 0;
    if (!isValidRequiredText(name, 80)) { setFormError("Укажите имя (не более 80 символов)."); return; }
    if (age === null) { setFormError("Возраст должен быть целым числом от 0 до 120."); return; }
    if (mForm.relation.trim().length > 60 || mForm.emoji.length > 16) { setFormError("Проверьте длину поля родства или эмодзи."); return; }
    setMembers(p => [...p, { id:createId(), name, relation:mForm.relation.trim(), age, emoji:mForm.emoji.trim() || "👤", gender:mForm.gender }]);
    setMForm({ name:"", relation:"", age:"", emoji:"👤", gender:"f" }); setShowAddMember(false); setFormError(null);
  }
  function addChild() {
    const name = cForm.name.trim();
    const birthYear = parseBoundedInteger(cForm.birthYear, 1900, CURRENT_YEAR);
    if (!isValidRequiredText(name, 80)) { setFormError("Укажите имя ребёнка (не более 80 символов)."); return; }
    if (birthYear === null) { setFormError(`Год рождения должен быть целым числом от 1900 до ${CURRENT_YEAR}.`); return; }
    if (cForm.emoji.length > 16) { setFormError("Слишком длинное значение эмодзи."); return; }
    setChildren(p => [...p, { id:createId(), name, birthYear, emoji:cForm.emoji.trim() || "👶", gender:cForm.gender }]);
    setCForm({ name:"", birthYear:"", emoji:"👶", gender:"f" }); setShowAddChild(false); setFormError(null);
  }

  async function deleteChild(child: Child) {
    if (!window.confirm(`Удалить профиль ребёнка «${child.name}» и все сохранённые медицинские данные этого профиля? Это действие нельзя отменить.`)) return;
    try {
      await deleteChildHealthRecords(child.id);
      setChildren(current => current.filter(item => item.id !== child.id));
      setChildDeleteError(null);
    } catch (cause) {
      setChildDeleteError(cause instanceof Error ? cause.message : "Не удалось удалить данные профиля ребёнка.");
    }
  }
  function addEvent() {
    const title = eForm.title.trim();
    if (!isValidRequiredText(title, 100)) { setFormError("Укажите название даты (не более 100 символов)."); return; }
    if (!isIsoDate(eForm.date)) { setFormError("Укажите корректную дату."); return; }
    if (eForm.emoji.length > 16 || !/^([01]\d|2[0-3]):[0-5]\d$/.test(eForm.time)) { setFormError("Проверьте эмодзи и время напоминания."); return; }
    const leadDays = Number(eForm.leadDays);
    if (!Number.isInteger(leadDays) || leadDays < 0 || leadDays > 365) { setFormError("Укажите срок напоминания от 0 до 365 дней."); return; }
    setEvents(p => [...p, { id:createId(), date:eForm.date, title, emoji:eForm.emoji.trim() || "📅", recurringYearly:eForm.recurringYearly, reminder:{ enabled:eForm.reminderEnabled, leadDays, time:eForm.time } }]);
    setEForm({ date:"", title:"", emoji:"📅", recurringYearly:true, reminderEnabled:true, leadDays:"1", time:"09:00" }); setShowAddEvent(false); setFormError(null);
  }

  return (
    <>
    <div hidden={!!viewingChild || !!viewingAdult} className="mx-auto w-full max-w-xl p-4 sm:p-8">
      <div className="flex items-start justify-between mb-7">
        <div>
          <h1 className="text-2xl font-bold text-foreground" style={{ fontFamily:"'Playfair Display', serif" }}>Семья</h1>
          <p className="text-sm text-muted-foreground">Близкие люди, дети и важные даты</p>
        </div>
        <EditToggle on={editMode} toggle={() => { setEditMode(e=>!e); setShowAddMember(false); setShowAddChild(false); setShowAddEvent(false); }}/>
      </div>

      {/* Adults */}
      <p className="text-xs font-semibold text-muted-foreground uppercase tracking-wider mb-3">Взрослые</p>
      <div className="grid grid-cols-2 gap-3 mb-3">
        {members.map(m => (
          <motion.div key={m.id} role="button" tabIndex={editMode ? -1 : 0} onClick={() => { if (!editMode) setViewingAdult(m); }} onKeyDown={event => { if (!editMode && (event.key === "Enter" || event.key === " ")) { event.preventDefault(); setViewingAdult(m); } }} aria-label={"Открыть медицинский профиль: " + m.name} className="relative cursor-pointer bg-card border border-border rounded-xl p-4 text-center hover:border-primary/40 transition-colors">
            {editMode && <span className="absolute top-1.5 right-1.5 text-[9px] text-muted-foreground">Профиль</span>}
            <div className="text-3xl mb-2">{m.emoji}</div>
            <p className="text-xs font-semibold text-foreground">{m.name}</p>
            <p className="text-[10px] text-muted-foreground mt-0.5">{m.relation}</p>
            <p className="text-[11px] text-muted-foreground mt-0.5" style={{ fontFamily:"'DM Mono', monospace" }}>{m.age} лет</p>
            {!editMode && <div className="mt-2 flex items-center justify-center gap-1 text-[10px] text-primary/60"><Heart size={9}/> здоровье близкого</div>}
          </motion.div>
        ))}
      </div>
      {editMode && (showAddMember ? (
        <div className="bg-card border border-primary/20 rounded-xl p-4 mb-5">
          <p className="text-xs font-semibold text-foreground mb-3">Добавить взрослого</p>
          <div className="grid grid-cols-2 gap-2 mb-3">
            <input aria-label="Имя взрослого" value={mForm.name} onChange={e=>setMForm(f=>({...f,name:e.target.value}))} placeholder="Имя" maxLength={80} required className={INP}/>
            <input aria-label="Эмодзи взрослого" value={mForm.emoji} onChange={e=>setMForm(f=>({...f,emoji:e.target.value}))} placeholder="Emoji" maxLength={16} className={INP}/>
            <input aria-label="Родство" value={mForm.relation} onChange={e=>setMForm(f=>({...f,relation:e.target.value}))} placeholder="Кто (Мама, Муж...)" maxLength={60} className={INP}/>
            <input aria-label="Возраст взрослого" value={mForm.age} onChange={e=>setMForm(f=>({...f,age:e.target.value}))} placeholder="Возраст" type="number" min={0} max={120} step={1} className={INP}/>
            <label className="text-xs text-muted-foreground">Пол для подбора анализов<select aria-label="Пол взрослого" value={mForm.gender} onChange={e=>setMForm(f=>({...f,gender:e.target.value as "f"|"m"}))} className={INP}><option value="f">Женский</option><option value="m">Мужской</option></select></label>
          </div>
          {formError && <p role="alert" className="mb-2 text-xs text-red-600">{formError}</p>}
          <div className="flex gap-2 justify-end">
            <button onClick={()=>setShowAddMember(false)} className="text-xs px-3 py-1.5 border border-border rounded-lg text-muted-foreground">Отмена</button>
            <button onClick={addMember} className="text-xs px-3 py-1.5 bg-primary text-primary-foreground rounded-lg">Добавить</button>
          </div>
        </div>
      ) : (
        <button onClick={()=>setShowAddMember(true)} className="w-full flex items-center justify-center gap-2 text-xs py-2 bg-primary/5 border border-primary/15 text-primary rounded-xl mb-5 hover:bg-primary/10 transition-all">
          <Plus size={12}/> Добавить взрослого
        </button>
      ))}

      {/* Children */}
      <p className="text-xs font-semibold text-muted-foreground uppercase tracking-wider mb-3 mt-5">Дети</p>
      {childDeleteError && <p role="alert" className="mb-3 text-xs text-red-600">{childDeleteError}</p>}
      {children.length===0 && !editMode && (
        <div className="text-xs text-muted-foreground text-center py-4 bg-card border border-dashed border-border rounded-xl mb-3">
          Дети не добавлены
        </div>
      )}
      {children.length>0 && (
        <div className="grid grid-cols-2 gap-3 mb-3">
          {children.map(child => {
            const age = CURRENT_YEAR - child.birthYear;
            return (
              <motion.div key={child.id} initial={{ opacity:0,scale:.95 }} animate={{ opacity:1,scale:1 }}
                className="relative bg-card border border-primary/15 rounded-xl p-4 text-center hover:border-primary/40 hover:shadow-sm transition-all group"
              >
                {editMode && <div className="absolute top-1.5 right-1.5 z-10"><DelBtn ariaLabel={`Удалить профиль ребёнка ${child.name}`} onClick={() => void deleteChild(child)}/></div>}
                <button type="button" disabled={editMode} aria-haspopup="true" aria-label={`Открыть профиль ребёнка ${child.name}, ${age} лет`} ref={childProfileTriggerRef} onClick={() => setViewingChild(child)} className="w-full rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2 disabled:cursor-default">
                  <div className="text-3xl mb-2">{child.emoji}</div>
                  <p className="text-xs font-semibold text-foreground">{child.name}</p>
                  <p className="text-[10px] text-muted-foreground mt-0.5">{age} {age===1?"год":age<5?"года":"лет"}</p>
                  {!editMode && (
                    <div className="mt-2 flex items-center justify-center gap-1 text-[10px] text-primary/60 group-hover:text-primary transition-colors">
                      <Heart size={9}/> здоровье ребёнка
                    </div>
                  )}
                </button>
              </motion.div>
            );
          })}
        </div>
      )}
      {editMode ? (showAddChild ? (
        <div className="bg-card border border-primary/20 rounded-xl p-4 mb-5">
          <p className="text-xs font-semibold text-foreground mb-3">Добавить ребёнка</p>
          <div className="grid grid-cols-2 gap-2 mb-2">
            <input aria-label="Имя ребёнка" value={cForm.name} onChange={e=>setCForm(f=>({...f,name:e.target.value}))} placeholder="Имя" maxLength={80} required className={INP}/>
            <input aria-label="Эмодзи ребёнка" value={cForm.emoji} onChange={e=>setCForm(f=>({...f,emoji:e.target.value}))} placeholder="Emoji 👶" maxLength={16} className={INP}/>
          </div>
          <input aria-label="Год рождения ребёнка" value={cForm.birthYear} onChange={e=>setCForm(f=>({...f,birthYear:e.target.value}))} placeholder="Год рождения (2022)" type="number" min={1900} max={CURRENT_YEAR} step={1} required className={`${INP} mb-3`}/>
          <label className="mb-3 block text-xs text-muted-foreground">Пол для подбора анализов<select aria-label="Пол ребёнка" value={cForm.gender} onChange={e=>setCForm(f=>({...f,gender:e.target.value as "f"|"m"}))} className={INP}><option value="f">Женский</option><option value="m">Мужской</option></select></label>
          {formError && <p role="alert" className="mb-2 text-xs text-red-600">{formError}</p>}
          <div className="flex gap-2 justify-end">
            <button onClick={()=>setShowAddChild(false)} className="text-xs px-3 py-1.5 border border-border rounded-lg text-muted-foreground">Отмена</button>
            <button onClick={addChild} className="text-xs px-3 py-1.5 bg-primary text-primary-foreground rounded-lg">Добавить</button>
          </div>
        </div>
      ) : (
        <button onClick={()=>setShowAddChild(true)} className="w-full flex items-center justify-center gap-2 text-xs py-2 bg-primary/5 border border-primary/15 text-primary rounded-xl mb-5 hover:bg-primary/10 transition-all">
          <Baby size={12}/> Добавить ребёнка
        </button>
      )) : (
        <button onClick={()=>{setEditMode(true);setShowAddChild(true);}} className="w-full flex items-center justify-center gap-2 text-xs py-2 bg-primary/5 border border-primary/15 text-primary rounded-xl mb-5 hover:bg-primary/10 transition-all">
          <Baby size={12}/> Добавить ребёнка
        </button>
      )}

      {/* Events */}
      <div className="flex items-center justify-between gap-2 mb-3 mt-2"><p className="text-xs font-semibold text-muted-foreground uppercase tracking-wider">Памятные даты</p><ReminderPermission enabled={notificationSettings.enabled} onEnable={enabled => setNotificationSettings({ enabled })}/></div>
      <div className="space-y-2.5">
        {events.map(ev => (
          <motion.div key={ev.id} id={`medical-source-family-${ev.id}`} initial={{ opacity:0,x:-12 }} animate={{ opacity:1,x:0 }} className="flex items-center gap-4 bg-card border border-border rounded-xl p-4">
            <span className="text-2xl shrink-0">{ev.emoji}</span>
            <div className="flex-1 min-w-0">
              <p className="text-sm font-medium text-foreground">{ev.title}</p>
              <p className="text-[11px] text-muted-foreground mt-0.5" style={{ fontFamily:"'DM Mono', monospace" }}>{ev.date}</p>
            </div>
            {editMode && <DelBtn onClick={()=>setEvents(p=>p.filter(e=>e.id!==ev.id))}/>}
          </motion.div>
        ))}
      </div>
      {editMode && (showAddEvent ? (
        <div className="bg-card border border-primary/20 rounded-xl p-4 mt-3">
          <div className="grid grid-cols-2 gap-2 mb-2">
            <input aria-label="Название памятной даты" value={eForm.title} onChange={e=>setEForm(f=>({...f,title:e.target.value}))} placeholder="Название события" maxLength={100} required className={INP}/>
            <input aria-label="Эмодзи памятной даты" value={eForm.emoji} onChange={e=>setEForm(f=>({...f,emoji:e.target.value}))} placeholder="Emoji" maxLength={16} className={INP}/>
          </div>
          <input type="date" aria-label="Дата памятного события" value={eForm.date} onChange={e=>setEForm(f=>({...f,date:e.target.value}))} className={`${INP} mb-3`}/>
          <label className="flex items-center gap-2 text-xs mb-2"><input type="checkbox" checked={eForm.recurringYearly} onChange={e=>setEForm(f=>({...f,recurringYearly:e.target.checked}))}/> Повторять каждый год</label>
          <label className="flex items-center gap-2 text-xs mb-2"><input type="checkbox" checked={eForm.reminderEnabled} onChange={e=>setEForm(f=>({...f,reminderEnabled:e.target.checked}))}/> Напоминать об этой дате</label>
          <div className="grid grid-cols-2 gap-2 mb-3"><label className="text-xs text-muted-foreground">За сколько дней<input type="number" min="0" max="365" value={eForm.leadDays} onChange={e=>setEForm(f=>({...f,leadDays:e.target.value}))} className={INP}/></label><label className="text-xs text-muted-foreground">Время<input type="time" value={eForm.time} onChange={e=>setEForm(f=>({...f,time:e.target.value}))} className={INP}/></label></div>
          {formError && <p role="alert" className="mb-2 text-xs text-red-600">{formError}</p>}
          <div className="flex gap-2 justify-end">
            <button onClick={()=>setShowAddEvent(false)} className="text-xs px-3 py-1.5 border border-border rounded-lg text-muted-foreground">Отмена</button>
            <button onClick={addEvent} className="text-xs px-3 py-1.5 bg-primary text-primary-foreground rounded-lg">Добавить</button>
          </div>
        </div>
      ) : (
        <button onClick={()=>setShowAddEvent(true)} className="w-full flex items-center justify-center gap-2 text-xs py-2 bg-primary/5 border border-primary/15 text-primary rounded-xl mt-3 hover:bg-primary/10 transition-all">
          <Plus size={12}/> Добавить дату
        </button>
      ))}
    </div>
    {viewingAdult && members.some(member => member.id === viewingAdult.id) && <AdultHealthView key={viewingAdult.id} member={viewingAdult} onBack={() => setViewingAdult(null)}/>}
    {viewingChild && children.some(child => child.id === viewingChild.id) && (
      <ChildHealthView key={viewingChild.id} child={viewingChild} initialSource={pendingChildSource?.childId === viewingChild.id ? pendingChildSource : null} onBack={() => { setViewingChild(null); setPendingChildSource(null); }}/>
    )}
    </>
  );
}
