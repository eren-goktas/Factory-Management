/**
 * Otomatik planlayıcı (saf fonksiyon, DB'den bağımsız; birim testleri tests/planner.test.ts).
 *
 * Kurallar:
 *  - Tek vardiya 08:00–19:00; kısa molalar ve iki gruplu öğle yemeği calendar.ts'deki gibi.
 *  - Bir atama tek bir günün içinde kalır (BR-03). Bir günde bitmeyen iş ertesi gün aynı makinede devam eder.
 *  - Operasyon sırası: önceki operasyon bitmeden sonraki başlayamaz.
 *  - Süre = usta ayarı + adet × çevrim süresi ÷ makine verimi. Verim hedefin altındaysa iş uzar ve uyarı verilir.
 *  - Aynı makinede aynı parça art arda gelirse yeniden ayar yapılmaz. Ayarı boştaki bir usta yapar.
 *  - Ekip: o gün gelmeyen çalışanlar atlanır; makine gereken operatör sayısı tamamlanmazsa o gün çalışmaz.
 *  - Bakım: makine bakım aralığını doldurduysa günün son saatinde bakım yapılır. Yük yüksekse bakım ertesi güne
 *    kayar, ama aralığın 1,25 katından sonra artık ertelenmez. Aralığın 1,5 katını aşan makine arıza verir (2 saat duruş).
 */
import {
  addDays, assignLunchGroups, atMinute, consume, dayStart, isWorkday, machinePauses, skipBlocked,
  MINUTE_MS, WORKDAY_END_MIN, WORKDAY_START_MIN, type Interval, type LunchGroup,
} from "@/lib/shift-calendar";

export interface PlanMachine {
  id: string;
  name: string;
  category: string;
  isActive: boolean;
  operatorsRequired: number;
  runsUnattended: boolean;
  maxBarDiameter: number | null;
  efficiency: number;
  targetEfficiency: number;
  maintenanceIntervalHours: number;
  maintenanceMinutes: number;
  hoursSinceMaintenance: number;
}

export interface PlanWorker {
  id: string;
  name: string;
  position: string; // USTA | OPERATOR | CIRAK
  skills: string[];
  lunchGroup: LunchGroup;
}

export interface PlanJob {
  id: string;
  code: string;
  priority: string;
  dueDate: number | null;
  category: string | null;
  barDiameter: number | null;
  partId: string | null;
  /** Kalan adet; çevrim süresi yoksa kullanılmaz. */
  remainingQty: number | null;
  cycleSeconds: number | null;
  setupMinutes: number;
  /** Çevrim süresi bilinmeyen (elle girilmiş) işler için toplam süre. */
  durationMinutes: number;
  predecessorId: string | null;
}

export interface PlanInput {
  /** Planın başladığı gün (yerel gün başı). */
  startDay: number;
  /** Bu andan önce iş başlatılmaz (geçmiş saatleri atlamak için). */
  notBefore?: number;
  days: number;
  machines: PlanMachine[];
  workers: PlanWorker[];
  /** `${userId}:${gün başı ms}` biçiminde gelmeyen çalışanlar. */
  absences: Set<string>;
  /** Önceden kayıtlı bakım/arıza dönemleri. */
  blocked: { machineId: string; start: number; end: number }[];
  jobs: PlanJob[];
  /** Fazla mesai senaryosu: vardiya sonuna eklenen dakika ve cumartesi çalışması (sipariş kontrolünde denenir). */
  overtime?: { extraMinutes?: number; saturday?: boolean };
}

export interface PlannedChunk {
  workOrderId: string;
  machineId: string;
  start: number;
  end: number;
  setupMinutes: number;
  setupById: string | null;
  operatorIds: string[];
  quantity: number | null;
}

export interface PlannedMaintenance { machineId: string; start: number; end: number; type: "PLANNED" | "BREAKDOWN"; description: string }
export interface CrewEntry { day: number; userId: string; machineId: string | null; lunchGroup: LunchGroup }
export type PlanWarningType = "MAINTENANCE_POSTPONED" | "BREAKDOWN" | "LOW_EFFICIENCY" | "NO_CREW" | "UNPLANNED" | "LATE";
export interface PlanWarning { type: PlanWarningType; message: string; machineId?: string; workOrderId?: string; day?: number }
export interface PlanResult {
  chunks: PlannedChunk[]; maintenance: PlannedMaintenance[]; crew: CrewEntry[]; warnings: PlanWarning[];
  /** Her işin planlanan bitişi; ufka sığmayan işlerde null. */
  finishes: Record<string, number | null>;
}

const PRIORITY_RANK: Record<string, number> = { URGENT: 0, HIGH: 1, MEDIUM: 2, LOW: 3 };
const BREAKDOWN_MINUTES = 120;
/** Bakım aralığının bu katından sonra yoğunluk olsa da bakım ertelenmez. */
const POSTPONE_LIMIT = 1.25;
const HOUR_SLOT = 60 * MINUTE_MS;
const MIN_CHUNK_MINUTES = 15;
const DAY_MINUTES = WORKDAY_END_MIN - WORKDAY_START_MIN;

const dateLabel = (ms: number) => new Date(ms).toLocaleDateString("en-GB", { weekday: "short", day: "2-digit", month: "2-digit" });

export function fitsMachine(job: Pick<PlanJob, "category" | "barDiameter">, m: Pick<PlanMachine, "category" | "maxBarDiameter" | "isActive">) {
  if (!m.isActive) return false;
  if (job.category && job.category !== m.category) return false;
  if (job.barDiameter != null && m.maxBarDiameter != null && job.barDiameter > m.maxBarDiameter) return false;
  return true;
}

/** İşin bu makinedeki saf çalışma süresi (dakika, ayar hariç). */
export function runMinutes(job: Pick<PlanJob, "remainingQty" | "cycleSeconds" | "durationMinutes">, m: Pick<PlanMachine, "efficiency">) {
  if (job.cycleSeconds && job.remainingQty != null) return (job.remainingQty * job.cycleSeconds) / 60 / Math.max(0.1, m.efficiency);
  return job.durationMinutes;
}

interface JobState {
  job: PlanJob;
  /** Kalan saf çalışma; adetli işlerde "ideal dakika" (verimden bağımsız), diğerlerinde gerçek dakika. */
  remainingIdeal: number;
  readyAt: number | null; // öncül bitişi; null = öncül henüz planlanmadı
  bound: string | null; // devam ettiği makine
  setupOn: string | null;
  finishAt: number | null;
  stuckDay: number;
}

export function autoPlan(input: PlanInput): PlanResult {
  const chunks: PlannedChunk[] = [];
  const maintenance: PlannedMaintenance[] = [];
  const crew: CrewEntry[] = [];
  const warnings: PlanWarning[] = [];
  const machines = input.machines.map((m) => ({ ...m }));
  const ustalar = input.workers.filter((w) => w.position === "USTA");
  const operators = input.workers.filter((w) => w.position !== "USTA");
  const lastPart = new Map<string, string | null>();
  const categories = new Set(machines.filter((m) => m.isActive).map((m) => m.category));

  const ideal = (j: PlanJob) => (j.cycleSeconds && j.remainingQty != null ? (j.remainingQty * j.cycleSeconds) / 60 : j.durationMinutes);
  const states = new Map<string, JobState>();
  for (const j of input.jobs) {
    const predPlanned = j.predecessorId && input.jobs.some((x) => x.id === j.predecessorId);
    states.set(j.id, {
      job: j, remainingIdeal: ideal(j), bound: null, setupOn: null, finishAt: null, stuckDay: -1,
      readyAt: predPlanned ? null : input.notBefore ?? input.startDay,
    });
  }
  const order = [...states.values()].sort((a, b) =>
    (PRIORITY_RANK[a.job.priority] ?? 2) - (PRIORITY_RANK[b.job.priority] ?? 2)
    || (a.job.dueDate ?? Infinity) - (b.job.dueDate ?? Infinity)
    || a.job.code.localeCompare(b.job.code));
  const unfinished = () => order.filter((s) => s.finishAt == null && s.remainingIdeal > 0.01);
  const realMinutes = (s: JobState, m: PlanMachine) => (s.job.cycleSeconds && s.job.remainingQty != null ? s.remainingIdeal / Math.max(0.1, m.efficiency) : s.remainingIdeal);

  const extraMin = input.overtime?.extraMinutes ?? 0;
  const worksOn = (day0: number) => isWorkday(day0) || (!!input.overtime?.saturday && new Date(day0).getDay() === 6);
  for (let d = 0; d < input.days; d++) {
    const day0 = addDays(input.startDay, d);
    if (!worksOn(day0)) continue;
    if (!unfinished().length) break;
    const dayEnd = atMinute(day0, WORKDAY_END_MIN + extraMin);
    const notBefore = Math.max(atMinute(day0, WORKDAY_START_MIN), input.notBefore ?? 0);
    if (notBefore >= dayEnd) continue;

    // 1) Ekip: gelenler, işi en çok bekleyen makineden başlayarak dağıtılır
    const present = (w: PlanWorker) => !input.absences.has(`${w.id}:${dayStart(day0)}`);
    const pool = operators.filter(present);
    const demand = (m: PlanMachine) => unfinished().reduce((sum, s) =>
      sum + (s.bound === m.id ? 10_000 : fitsMachine(s.job, m) ? realMinutes(s, m) / Math.max(1, machines.filter((x) => fitsMachine(s.job, x)).length) : 0), 0);
    const crewOf = new Map<string, PlanWorker[]>();
    for (const m of [...machines].filter((x) => x.isActive).sort((a, b) => demand(b) - demand(a))) {
      if (demand(m) <= 0) continue;
      // Başka makine tiplerinde de çalışabilenler sona bırakılır: kıt beceriler boşa harcanmaz
      const versatility = (w: PlanWorker) => w.skills.filter((s) => s !== m.category && categories.has(s)).length;
      const skilled = pool.filter((w) => w.skills.includes(m.category)).sort((a, b) => versatility(a) - versatility(b) || a.skills.length - b.skills.length);
      if (skilled.length < m.operatorsRequired) {
        warnings.push({ type: "NO_CREW", machineId: m.id, day: day0, message: `${dateLabel(day0)}: ${m.name} has not enough operators (${skilled.length}/${m.operatorsRequired}); machine idle that day.` });
        continue;
      }
      const picked = skilled.slice(0, m.operatorsRequired);
      crewOf.set(m.id, picked);
      for (const w of picked) pool.splice(pool.indexOf(w), 1);
    }
    const presentUstalar = ustalar.filter(present);
    const groups = assignLunchGroups([
      ...Array.from(crewOf.entries()).flatMap(([machineId, ws]) => ws.map((w) => ({ id: w.id, preferred: w.lunchGroup, machineId }))),
      ...pool.map((w) => ({ id: w.id, preferred: w.lunchGroup, machineId: null })),
      ...presentUstalar.map((w) => ({ id: w.id, preferred: w.lunchGroup, machineId: null })),
    ]);
    for (const [machineId, ws] of Array.from(crewOf.entries())) for (const w of ws) crew.push({ day: day0, userId: w.id, machineId, lunchGroup: groups.get(w.id)! });
    for (const w of [...pool, ...presentUstalar]) crew.push({ day: day0, userId: w.id, machineId: null, lunchGroup: groups.get(w.id)! });

    // 2) Bakım kararı ve makinenin o günkü engelli aralıkları
    const blockedOf = new Map<string, Interval[]>();
    // Bakım/arıza aralıkları: bir atama bunların üzerinden geçemez, parça bölünür
    const hardOf = new Map<string, Interval[]>();
    const maintainedToday = new Set<string>();
    for (const m of machines) {
      const ws = crewOf.get(m.id) ?? [];
      const blocked: Interval[] = [
        ...machinePauses(day0, { unattended: m.runsUnattended, crewGroups: ws.map((w) => groups.get(w.id)!) }),
        ...input.blocked.filter((b) => b.machineId === m.id && b.end > day0 && b.start < dayEnd).map((b) => [b.start, b.end] as Interval),
      ];
      const sameType = machines.filter((x) => x.isActive && x.category === m.category).length || 1;
      const backlog = unfinished().filter((s) => fitsMachine(s.job, m)).reduce((sum, s) => sum + realMinutes(s, m), 0) / sameType;
      const highLoad = backlog > DAY_MINUTES;
      if (m.isActive && m.hoursSinceMaintenance >= m.maintenanceIntervalHours * 1.5) {
        const s = atMinute(day0, 11 * 60), e = s + BREAKDOWN_MINUTES * MINUTE_MS;
        maintenance.push({ machineId: m.id, start: s, end: e, type: "BREAKDOWN", description: `Breakdown: no maintenance for ${Math.round(m.hoursSinceMaintenance)} h` });
        blocked.push([s, e]);
        warnings.push({ type: "BREAKDOWN", machineId: m.id, day: day0, message: `${dateLabel(day0)}: ${m.name} maintenance is long overdue (${Math.round(m.hoursSinceMaintenance)} h / ${m.maintenanceIntervalHours} h), a 2-hour breakdown is expected.` });
        m.hoursSinceMaintenance = 0;
      } else if (m.isActive && m.hoursSinceMaintenance >= m.maintenanceIntervalHours) {
        if (highLoad && m.hoursSinceMaintenance < m.maintenanceIntervalHours * POSTPONE_LIMIT) {
          warnings.push({ type: "MAINTENANCE_POSTPONED", machineId: m.id, day: day0, message: `${dateLabel(day0)}: ${m.name} maintenance postponed to the next day due to high load (${Math.round(m.hoursSinceMaintenance)} h / ${m.maintenanceIntervalHours} h).` });
        } else {
          const e = dayEnd, s = e - m.maintenanceMinutes * MINUTE_MS;
          maintenance.push({ machineId: m.id, start: s, end: e, type: "PLANNED", description: `Periodic maintenance (${m.maintenanceMinutes} min)` });
          blocked.push([s, e]);
          maintainedToday.add(m.id);
        }
      }
      blockedOf.set(m.id, blocked);
      hardOf.set(m.id, blocked.filter((b) => !machinePauses(day0, { unattended: m.runsUnattended, crewGroups: ws.map((w) => groups.get(w.id)!) }).some(([ps, pe]) => ps === b[0] && pe === b[1])));
    }

    // 3) Dağıtım: önce yarım kalan işler kendi makinesinde, sonra öncelik sırasıyla en erken başlayabilen makine
    const cursor = new Map(machines.map((m) => [m.id, notBefore]));
    const ustaBusy = new Map<string, Interval[]>(presentUstalar.map((u) => [u.id, []]));

    const place = (s: JobState, m: PlanMachine, startAt: number): boolean => {
      const blocked = blockedOf.get(m.id)!;
      let start = skipBlocked(startAt, blocked);
      const needSetup = s.setupOn !== m.id && !(s.job.partId && lastPart.get(m.id) === s.job.partId) ? s.job.setupMinutes : 0;
      let setupBy: string | null = null;
      let runStart = start;
      // Sıradaki bakım/arıza başlangıcı: ayar da üretim de bunun üzerinden geçemez
      const nextHard = (t: number) => Math.min(dayEnd, ...hardOf.get(m.id)!.map(([hs]) => hs).filter((hs) => hs >= t));
      if (needSetup > 0) {
        // Boştaki ilk usta; yoksa ustanın boşaldığı ana kadar bekle
        let found: { id: string; end: number } | null = null;
        let tryAt = start;
        for (let guard = 0; guard < 200 && !found && tryAt < dayEnd; guard++) {
          for (const u of presentUstalar) {
            const busy = ustaBusy.get(u.id)!;
            const r = consume(tryAt, needSetup, blocked, nextHard(tryAt));
            if (r.used < needSetup) continue;
            if (!busy.some(([bs, be]) => tryAt < be && bs < r.end)) { found = { id: u.id, end: r.end }; break; }
          }
          if (!found) {
            // Ayar bakımdan önce bitmiyorsa bakımdan sonra dene; değilse ustanın boşalmasını bekle
            const fits = consume(tryAt, needSetup, blocked, nextHard(tryAt)).used >= needSetup;
            const nextFree = fits
              ? Math.min(...Array.from(ustaBusy.values()).flat().map(([, be]) => be).filter((be) => be > tryAt))
              : skipBlocked(nextHard(tryAt), blocked);
            if (!isFinite(nextFree) || nextFree <= tryAt) break;
            tryAt = nextFree;
          }
        }
        if (!found) return false;
        start = tryAt;
        setupBy = found.id;
        ustaBusy.get(found.id)!.push([start, found.end]);
        runStart = found.end;
      }
      const want = realMinutes(s, m);
      let r = consume(runStart, want, blocked, nextHard(runStart));
      // Bakıma kadar anlamlı süre kalmıyorsa (ayar yoksa) bakımdan sonra başla
      while (needSetup === 0 && r.used < Math.min(MIN_CHUNK_MINUTES, want) && nextHard(runStart) < dayEnd) {
        runStart = start = skipBlocked(nextHard(runStart), blocked);
        r = consume(runStart, want, blocked, nextHard(runStart));
      }
      if (r.used < Math.min(MIN_CHUNK_MINUTES, want) && needSetup === 0) return false;
      const scale = s.job.cycleSeconds && s.job.remainingQty != null ? Math.max(0.1, m.efficiency) : 1;
      const doneIdeal = Math.min(s.remainingIdeal, r.used * scale);
      const qty = s.job.cycleSeconds && s.job.remainingQty != null ? Math.round((doneIdeal * 60) / s.job.cycleSeconds) : null;
      chunks.push({
        workOrderId: s.job.id, machineId: m.id, start, end: r.end, setupMinutes: needSetup, setupById: setupBy,
        operatorIds: (crewOf.get(m.id) ?? []).map((w) => w.id), quantity: qty,
      });
      s.remainingIdeal -= doneIdeal;
      s.setupOn = m.id;
      lastPart.set(m.id, s.job.partId);
      m.hoursSinceMaintenance += r.used / 60;
      cursor.set(m.id, r.end);
      if (s.remainingIdeal <= 0.01) {
        s.finishAt = r.end;
        s.bound = null;
        for (const t of order) if (t.job.predecessorId === s.job.id) t.readyAt = r.end;
      } else s.bound = m.id;
      return true;
    };

    for (let guard = 0; guard < 500; guard++) {
      let placed = false;
      // Yarım kalanlar
      for (const s of unfinished().filter((x) => x.bound && crewOf.has(x.bound))) {
        const m = machines.find((x) => x.id === s.bound)!;
        if (cursor.get(m.id)! < dayEnd - MIN_CHUNK_MINUTES * MINUTE_MS && place(s, m, Math.max(cursor.get(m.id)!, s.readyAt ?? 0))) placed = true;
      }
      // Yeni işler
      for (const s of unfinished()) {
        if (s.bound || s.readyAt == null || s.readyAt >= dayEnd || s.stuckDay === d) continue;
        const options = machines
          .filter((m) => crewOf.has(m.id) && fitsMachine(s.job, m) && !order.some((o) => o.bound === m.id && o.finishAt == null))
          .map((m) => ({ m, at: Math.max(cursor.get(m.id)!, s.readyAt!) }))
          .filter((o) => o.at < dayEnd - MIN_CHUNK_MINUTES * MINUTE_MS)
          // Yakın başlangıçlarda küçük kapasiteli makine seçilir: büyük çaplı tezgahlar büyük parçalara kalır
          .sort((a, b) => Math.floor(a.at / HOUR_SLOT) - Math.floor(b.at / HOUR_SLOT)
            || (a.m.maxBarDiameter ?? Infinity) - (b.m.maxBarDiameter ?? Infinity) || a.at - b.at || b.m.efficiency - a.m.efficiency);
        if (!options.length) continue; // makineler şu an dolu; biri boşalınca yeniden denenir
        if (options.some((o) => place(s, o.m, o.at))) { placed = true; break; }
        s.stuckDay = d;
      }
      if (!placed) break;
    }

    for (const id of Array.from(maintainedToday)) machines.find((m) => m.id === id)!.hoursSinceMaintenance = 0;
  }

  // Uyarılar: planlanamayan, gecikecek işler ve hedefin altında verim
  for (const s of order) {
    if (s.finishAt == null && s.remainingIdeal > 0.01) {
      warnings.push({ type: "UNPLANNED", workOrderId: s.job.id, message: `${s.job.code} did not fit in the planning horizon${s.readyAt == null ? " (previous operation could not be planned)" : ""}.` });
    } else if (s.finishAt != null && s.job.dueDate != null && s.finishAt > s.job.dueDate) {
      warnings.push({ type: "LATE", workOrderId: s.job.id, message: `${s.job.code} finishes after its due date (${dateLabel(s.finishAt)}).` });
    }
  }
  for (const m of input.machines) {
    if (m.efficiency < m.targetEfficiency && chunks.some((c) => c.machineId === m.id)) {
      const extra = Math.round((m.targetEfficiency / m.efficiency - 1) * 100);
      warnings.push({ type: "LOW_EFFICIENCY", machineId: m.id, message: `${m.name} efficiency is ${Math.round(m.efficiency * 100)}%, target ${Math.round(m.targetEfficiency * 100)}%: jobs take about ${extra}% longer and continue until the quantity is complete.` });
    }
  }
  const finishes = Object.fromEntries(order.map((s) => [s.job.id, s.finishAt]));
  return { chunks, maintenance, crew, warnings, finishes };
}
