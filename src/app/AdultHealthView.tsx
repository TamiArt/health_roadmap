import { useId, useState } from "react";
import { ArrowLeft } from "lucide-react";
import type { FamilyMember, DentalRecord, VaccineStatus } from "./models";
import { usePersistentState } from "./storage";
import { getLabStages } from "./labCatalog";
import { LabTestsTab, DentalTab } from "./HealthSection";
import { LabResultsTab } from "./LabResultsTab";
import { MedicalHistoryTab } from "./MedicalHistoryTab";
import { UltrasoundTab } from "./UltrasoundTab";
import { VaccinesTab } from "./VaccinesTab";
import { HealthEventsTab, MonitoringTab } from "./HealthTrackingTabs";
import { handleTabListKeyDown } from "./tabNavigation";
import { adultHealthStoragePrefix } from "./adultHealthStorage";

type AdultTab = "tests" | "vaccines" | "dental" | "history" | "events" | "monitoring" | "ultrasound";

export function AdultHealthView({ member, onBack }: { member: FamilyMember; onBack: () => void }) {
  const [tab, setTab] = useState<AdultTab>("tests");
  const tabsId = useId();
  const prefix = adultHealthStoragePrefix(member.id);
  const stages = getLabStages(["base", "young_adult", "adult", "reproductive", "thrombosis", "iron_deficit", "autoimmune", "gynecology", "urology"]);
  const [vaccines, setVaccines, vaccinesReady, vaccinesError] = usePersistentState<Record<string, VaccineStatus>>(`${prefix}vaccineStatuses`, {});
  const [teeth, setTeeth, teethReady, teethError] = usePersistentState<Record<number, DentalRecord>>(`${prefix}toothData`, {});
  const tabs: Array<[AdultTab, string]> = [["tests", "Анализы"], ["vaccines", "Прививки"], ["dental", "Стоматолог"], ["history", "История"], ["events", "События"], ["monitoring", "На контроле"], ["ultrasound", "УЗИ"]];
  if (!vaccinesReady || !teethReady) return <div role="status" aria-live="polite" aria-busy="true" className="p-8 text-sm text-muted-foreground">Загрузка медицинских данных…</div>;
  if (vaccinesError || teethError) return <div role="alert" className="p-8 text-sm text-red-600">{vaccinesError ?? teethError}</div>;
  return <div className="mx-auto w-full max-w-xl p-4 sm:p-8" onKeyDown={event => { if (event.key === "Escape") { event.preventDefault(); onBack(); } }}>
    <button type="button" autoFocus onClick={onBack} className="mb-5 flex items-center gap-2 text-xs text-muted-foreground"><ArrowLeft size={13}/> Вернуться к семье</button>
    <div className="mb-6 flex items-center gap-4"><div className="flex h-14 w-14 items-center justify-center rounded-2xl bg-primary/10 text-3xl">{member.emoji}</div><div><h1 className="text-xl font-bold text-foreground">{member.name}</h1><p className="text-sm text-muted-foreground">{member.relation || "Взрослый близкий"}{member.age ? ` · ${member.age} лет` : ""}</p><span className="mt-1 inline-block rounded-full bg-primary/10 px-2 py-0.5 text-[11px] font-medium text-primary">Медицинский профиль взрослого</span></div></div>
    <div role="tablist" aria-label={`Разделы здоровья: ${member.name}`} aria-orientation="horizontal" className="mb-6 flex flex-wrap gap-1 rounded-lg bg-muted p-1">
      {tabs.map(([id, label]) => <button key={id} id={`${tabsId}-tab-${id}`} type="button" role="tab" aria-selected={tab === id} aria-controls={`${tabsId}-panel-${id}`} tabIndex={tab === id ? 0 : -1} onKeyDown={handleTabListKeyDown} onClick={() => setTab(id)} className={`min-w-[88px] flex-1 rounded-md py-1.5 text-xs font-medium transition-all ${tab === id ? "bg-card text-foreground shadow-sm" : "text-muted-foreground hover:text-foreground"}`}>{label}</button>)}
    </div>
    <div id={`${tabsId}-panel-tests`} role="tabpanel" aria-labelledby={`${tabsId}-tab-tests`} hidden={tab !== "tests"}><LabTestsTab stages={stages} defaultGender={member.gender ?? "f"} storageKey={`${prefix}labUploads`} reportStorageKey={`${prefix}labResultEntries`}/></div>
    <div id={`${tabsId}-panel-vaccines`} role="tabpanel" aria-labelledby={`${tabsId}-tab-vaccines`} hidden={tab !== "vaccines"}><VaccinesTab statuses={vaccines} setStatuses={setVaccines} recordsStorageKey={`${prefix}vaccineRecords`}/></div>
    <div id={`${tabsId}-panel-dental`} role="tabpanel" aria-labelledby={`${tabsId}-tab-dental`} hidden={tab !== "dental"}><DentalTab data={teeth} onChange={setTeeth}/></div>
    <div id={`${tabsId}-panel-history`} role="tabpanel" aria-labelledby={`${tabsId}-tab-history`} hidden={tab !== "history"}><MedicalHistoryTab storagePrefix={prefix} profileId={member.id} profileLabel={member.name}/><div className="mt-6"><LabResultsTab storageKey={`${prefix}labResultEntries`}/></div></div>
    <div id={`${tabsId}-panel-events`} role="tabpanel" aria-labelledby={`${tabsId}-tab-events`} hidden={tab !== "events"}><HealthEventsTab storageKey={`${prefix}healthEvents`}/></div>
    <div id={`${tabsId}-panel-monitoring`} role="tabpanel" aria-labelledby={`${tabsId}-tab-monitoring`} hidden={tab !== "monitoring"}><MonitoringTab storageKey={`${prefix}healthMonitoring`}/></div>
    <div id={`${tabsId}-panel-ultrasound`} role="tabpanel" aria-labelledby={`${tabsId}-tab-ultrasound`} hidden={tab !== "ultrasound"}><UltrasoundTab storageKey={`${prefix}ultrasoundRecords`}/></div>
  </div>;
}
