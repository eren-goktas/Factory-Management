/**
 * Sipariş yapılabilirlik kontrolü (UC-09) ve kapasite görünümü.
 *
 * Yeni bir siparişin mevcut yük altında teslim tarihine yetişip yetişmeyeceğini, gerçek planlayıcıyı
 * (autoPlan) veritabanına yazmadan "kuru" çalıştırarak tahmin eder. Sonuç bir karar (FEASIBLE / RISKY /
 * NOT_FEASIBLE), en erken söz verilebilecek teslim tarihi (capable-to-promise), darboğaz makine tipi,
 * hammadde yeterliliği ve gecikme varsa fazla mesai senaryolarıdır.
 */
import { prisma } from "@/lib/database";
import { autoPlan, type PlanInput, type PlanJob, type PlanResult } from "@/lib/planning-engine";
import { loadPlanInput, roundedNow } from "@/lib/auto-plan-service";
import { addDays, dayStart, isWorkday, MINUTE_MS, WORKDAY_END_MIN, WORKDAY_START_MIN } from "@/lib/shift-calendar";
import { PLANNING_HORIZON_DAYS } from "@/lib/roles-and-statuses";

export type Verdict = "FEASIBLE" | "RISKY" | "NOT_FEASIBLE";

/** Teslimden önce bu kadar saatten az pay kalırsa sipariş riskli sayılır. */
export const RISK_SLACK_HOURS = 24;
/** Darboğaz makine tipinin yükü bu oranı aşarsa sipariş riskli sayılır. */
export const RISK_LOAD = 0.95;
const HOUR_MS = 60 * MINUTE_MS;

export const OVERTIME_SCENARIOS = [
  { label: "Overtime 19:00–21:00 on weekdays", extraMinutes: 120, saturday: false },
  { label: "Saturday shift 08:00–19:00", extraMinutes: 0, saturday: true },
  { label: "Weekday overtime + Saturday shift", extraMinutes: 120, saturday: true },
] as const;

/**
 * İş kuralı BR-09 (karar tablosu):
 *  | Planlanan bitiş            | Hammadde | Darboğaz yükü | Karar         |
 *  | yok (31 gün ufkuna sığmaz) | -        | -             | NOT_FEASIBLE  |
 *  | teslimden sonra            | -        | -             | NOT_FEASIBLE  |
 *  | teslimden < 24 sa önce     | -        | -             | RISKY         |
 *  | teslimden ≥ 24 sa önce     | eksik    | -             | RISKY         |
 *  | teslimden ≥ 24 sa önce     | yeterli  | ≥ %95         | RISKY         |
 *  | teslimden ≥ 24 sa önce     | yeterli  | < %95         | FEASIBLE      |
 * Sınır örneği: bitiş = teslim − 24 saat tam ise FEASIBLE; bitiş = teslim ise RISKY; bitiş = teslim + 1 dk ise NOT_FEASIBLE.
 */
export function judge(finishAt: number | null, dueDate: number, opts: { materialOk: boolean; bottleneckLoad: number }): Verdict {
  if (finishAt == null || finishAt > dueDate) return "NOT_FEASIBLE";
  if (dueDate - finishAt < RISK_SLACK_HOURS * HOUR_MS) return "RISKY";
  if (!opts.materialOk || opts.bottleneckLoad >= RISK_LOAD) return "RISKY";
  return "FEASIBLE";
}

/** En erken söz verilebilecek teslim: işin bittiği günün vardiya sonu. */
export const promiseDate = (finishAt: number) => dayStart(finishAt) + WORKDAY_END_MIN * MINUTE_MS;

/** [from, to) aralığındaki çalışma dakikası (vardiya içi). */
export function workingMinutes(from: number, to: number, extraMinutes = 0) {
  let total = 0;
  for (let d = dayStart(from); d < to; d = addDays(d, 1)) {
    if (!isWorkday(d)) continue;
    const s = Math.max(from, d + WORKDAY_START_MIN * MINUTE_MS), e = Math.min(to, d + (WORKDAY_END_MIN + extraMinutes) * MINUTE_MS);
    if (e > s) total += (e - s) / MINUTE_MS;
  }
  return total;
}

/** Makine tipinin [from, to) aralığındaki doluluk oranı (planlanan parçalar / çalışma dakikası). */
export function categoryLoad(result: PlanResult, input: Pick<PlanInput, "machines">, category: string, from: number, to: number) {
  const ids = new Set(input.machines.filter((m) => m.isActive && m.category === category).map((m) => m.id));
  if (!ids.size || to <= from) return 0;
  const busy = result.chunks.filter((c) => ids.has(c.machineId))
    .reduce((sum, c) => sum + Math.max(0, Math.min(c.end, to) - Math.max(c.start, from)) / MINUTE_MS, 0);
  const capacity = ids.size * workingMinutes(from, to);
  return capacity ? busy / capacity : 0;
}

export interface MaterialCheck {
  stockCode: string; material: string; unit: string;
  required: number; onHand: number; reserved: number; available: number; enough: boolean; belowMinimum: boolean;
}

/** Hammadde: stok − açık siparişlerin kalan ihtiyacı ≥ bu siparişin ihtiyacı mı? */
export async function checkMaterial(partId: string, quantity: number): Promise<MaterialCheck | null> {
  const part = await prisma.part.findUnique({ where: { id: partId }, include: { stock: { include: { parts: { select: { id: true, materialPerPiece: true } } } } } });
  if (!part?.stock || part.materialPerPiece <= 0) return null;
  const perPiece = new Map(part.stock.parts.map((p) => [p.id, p.materialPerPiece]));
  // Hammadde ilk operasyonda tüketilir: rotanın ilk iş emirleri (öncülü olmayanlar)
  const open = await prisma.workOrder.findMany({
    where: { partId: { in: Array.from(perPiece.keys()) }, predecessorId: null, status: { not: "COMPLETED" }, type: "PRODUCTION" },
    select: { partId: true, quantity: true, producedQty: true },
  });
  const reserved = open.reduce((sum, w) => sum + Math.max(0, (w.quantity ?? 0) - w.producedQty) * (perPiece.get(w.partId!) ?? 0), 0);
  const required = quantity * part.materialPerPiece;
  const available = part.stock.quantity - reserved;
  const r2 = (x: number) => Math.round(x * 100) / 100;
  return {
    stockCode: part.stock.code, material: part.stock.material, unit: part.stock.unit,
    required: r2(required), onHand: r2(part.stock.quantity), reserved: r2(reserved), available: r2(available),
    enough: required <= available, belowMinimum: available - required < part.stock.minQuantity,
  };
}

export interface OrderCheckInput { partId: string; quantity: number; dueDate: Date; priority?: string }
export interface ScenarioResult { label: string; extraMinutes: number; saturday: boolean; finishAt: number | null; onTime: boolean }
export interface OrderCheckResult {
  verdict: Verdict;
  summary: string;
  reasons: string[];
  dueDate: number;
  finishAt: number | null;
  slackHours: number | null;
  promiseDate: number | null;
  bottleneck: { category: string; load: number } | null;
  material: MaterialCheck | null;
  overtime: ScenarioResult[];
  operations: { seq: number; name: string; category: string; hours: number }[];
}

const fmt = (ms: number) => new Date(ms).toLocaleString("en-GB", { weekday: "short", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });
const NEW = "__new__";

/** Siparişin rota operasyonlarını, mevcut işlere eklenecek varsayımsal planlayıcı işlerine çevirir. */
export function orderJobs(part: { id: string; barDiameter: number | null; operations: { seq: number; name: string; machineCategory: string; cycleSeconds: number; setupMinutes: number }[] },
  input: OrderCheckInput): PlanJob[] {
  let prev: string | null = null;
  return part.operations.map((op) => {
    const id = `${NEW}${op.seq}`;
    const job: PlanJob = {
      id, code: `NEW-${op.seq}`, priority: input.priority ?? "MEDIUM", dueDate: +input.dueDate, category: op.machineCategory,
      barDiameter: part.barDiameter, partId: part.id, remainingQty: input.quantity, cycleSeconds: op.cycleSeconds,
      setupMinutes: op.setupMinutes, durationMinutes: op.setupMinutes + (input.quantity * op.cycleSeconds) / 60, predecessorId: prev,
    };
    prev = id;
    return job;
  });
}

/** UC-09 ana işlem: siparişi kaydetmeden yapılabilirliğini değerlendirir. */
export async function checkOrder(input: OrderCheckInput): Promise<OrderCheckResult | { error: string; status: number }> {
  const part = await prisma.part.findUnique({ where: { id: input.partId }, include: { operations: { orderBy: { seq: "asc" } } } });
  if (!part) return { error: "Part not found", status: 404 };
  if (!part.operations.length) return { error: "Part has no routing defined", status: 400 };
  const now = roundedNow();
  const due = +input.dueDate;
  if (due <= now) return { error: "Due date must be in the future", status: 400 };

  const base = await loadPlanInput(dayStart(now), PLANNING_HORIZON_DAYS, now);
  const jobs = orderJobs(part, input);
  const run = (overtime?: PlanInput["overtime"]) => {
    const planInput = { ...base, jobs: [...base.jobs, ...jobs], overtime };
    return { planInput, result: autoPlan(planInput) };
  };
  const { planInput, result } = run();
  const lastId = jobs[jobs.length - 1].id;
  const finishAt = result.finishes[lastId] ?? null;

  // Darboğaz: siparişin kullandığı makine tiplerinden en dolu olanı (şimdiden teslime/bitişe kadar)
  const until = Math.max(due, finishAt ?? due);
  const loads = Array.from(new Set(part.operations.map((o) => o.machineCategory)))
    .map((category) => ({ category, load: Math.round(categoryLoad(result, planInput, category, now, until) * 100) / 100 }))
    .sort((a, b) => b.load - a.load);
  const bottleneck = loads[0] ?? null;
  const material = await checkMaterial(part.id, input.quantity);
  const verdict = judge(finishAt, due, { materialOk: material?.enough ?? true, bottleneckLoad: bottleneck?.load ?? 0 });

  const reasons: string[] = [];
  const slackHours = finishAt == null ? null : Math.round(((due - finishAt) / HOUR_MS) * 10) / 10;
  if (finishAt == null) reasons.push(`The order does not fit in the ${PLANNING_HORIZON_DAYS}-day planning horizon with the current load.`);
  else if (finishAt > due) reasons.push(`Planned finish ${fmt(finishAt)} is ${Math.abs(slackHours!)} h after the due date.`);
  else reasons.push(`Planned finish ${fmt(finishAt)}, ${slackHours} h before the due date.`);
  if (finishAt != null && finishAt <= due && due - finishAt < RISK_SLACK_HOURS * HOUR_MS) reasons.push(`Less than ${RISK_SLACK_HOURS} h of slack: any breakdown makes it late.`);
  if (bottleneck) reasons.push(`Bottleneck: ${bottleneck.category} machines are ${Math.round(bottleneck.load * 100)}% loaded until ${fmt(until)}.`);
  if (material && !material.enough) reasons.push(`Material shortage: needs ${material.required} ${material.unit} of ${material.stockCode}, only ${material.available} ${material.unit} free.`);
  else if (material?.belowMinimum) reasons.push(`Material ${material.stockCode} drops below its minimum stock after this order.`);

  const overtime: ScenarioResult[] = [];
  if (verdict !== "FEASIBLE" && (finishAt == null || finishAt > due - RISK_SLACK_HOURS * HOUR_MS)) {
    for (const s of OVERTIME_SCENARIOS) {
      const f = run({ extraMinutes: s.extraMinutes, saturday: s.saturday }).result.finishes[lastId] ?? null;
      overtime.push({ ...s, finishAt: f, onTime: f != null && f <= due });
    }
  }

  const summary = verdict === "FEASIBLE"
    ? `Can be done: finishes ${fmt(finishAt!)} with ${slackHours} h to spare.`
    : verdict === "RISKY"
      ? `Possible but risky: ${reasons.slice(1).join(" ") || reasons[0]}`
      : finishAt == null
        ? "Not feasible: the order does not fit in the planning horizon."
        : `Not feasible by the due date. Earliest promise date: ${new Date(promiseDate(finishAt)).toLocaleDateString("en-GB")}.`;

  return {
    verdict, summary, reasons, dueDate: due, finishAt, slackHours,
    promiseDate: finishAt == null ? null : promiseDate(finishAt),
    bottleneck, material, overtime,
    operations: part.operations.map((o) => ({ seq: o.seq, name: o.name, category: o.machineCategory, hours: Math.round(((o.setupMinutes + (input.quantity * o.cycleSeconds) / 60) / 60) * 10) / 10 })),
  };
}

export interface PendingForecast { workOrderId: string; code: string; finishAt: number | null; dueDate: number | null; verdict: Verdict | null }

/** Açık tüm işlerin mevcut yükle tahmini bitişi ve kararı (İş Emirleri listesindeki rozetler). */
export async function forecastOpenOrders(): Promise<PendingForecast[]> {
  const now = roundedNow();
  const input = await loadPlanInput(dayStart(now), PLANNING_HORIZON_DAYS, now);
  const result = autoPlan(input);
  return input.jobs.map((j) => {
    const finishAt = result.finishes[j.id] ?? null;
    return { workOrderId: j.id, code: j.code, finishAt, dueDate: j.dueDate, verdict: j.dueDate == null ? null : judge(finishAt, j.dueDate, { materialOk: true, bottleneckLoad: 0 }) };
  });
}

export interface HeatCell { category: string; week: number; weekStart: number; capacityHours: number; demandHours: number; load: number }

/** Önümüzdeki haftalar için makine tipi başına kapasite ve teslim tarihine göre talep (yük ısı haritası). */
export async function capacityHeatmap(weeks = 4): Promise<{ weeks: number[]; categories: string[]; cells: HeatCell[] }> {
  const now = Date.now();
  const today = dayStart(now);
  const monday = addDays(today, -((new Date(today).getDay() + 6) % 7));
  const weekStarts = Array.from({ length: weeks }, (_, i) => addDays(monday, i * 7));
  const [machines, jobs] = await Promise.all([
    prisma.machine.findMany({ where: { isActive: true } }),
    prisma.workOrder.findMany({ where: { type: "PRODUCTION", status: { not: "COMPLETED" }, approvalStatus: { not: "REJECTED" } } }),
  ]);
  const categories = Array.from(new Set(machines.map((m) => m.category))).sort();
  const cells: HeatCell[] = [];
  for (const [w, ws] of weekStarts.entries()) {
    const from = Math.max(ws, now), to = addDays(ws, 7);
    for (const category of categories) {
      const ms = machines.filter((m) => m.category === category);
      // Etkin kapasite: vardiya dakikası × verim; operatörlü makinelerde molalar düşülür, bakım payı ayrılır
      const capacityHours = ms.reduce((sum, m) => {
        const minutes = workingMinutes(from, to);
        const attended = m.runsUnattended ? 1 : (660 - 30 - (m.operatorsRequired > 1 ? 0 : 60)) / 660;
        const maintenance = (minutes / 60 / m.maintenanceIntervalHours) * m.maintenanceMinutes;
        return sum + Math.max(0, (minutes * attended - maintenance) * m.efficiency) / 60;
      }, 0);
      const demandHours = jobs.filter((j) => j.machineCategory === category).filter((j) => {
        const due = j.dueDate ? +j.dueDate : to - 1;
        return w === 0 ? due < to : due >= ws && due < to;
      }).reduce((sum, j) => {
        const remaining = j.quantity != null && j.cycleSeconds ? Math.max(0, j.quantity - (j.producedQty - j.scrapQty)) : null;
        const hours = remaining != null ? ((remaining * j.cycleSeconds!) / 60 + (j.producedQty > 0 ? 0 : j.setupMinutes ?? 0)) / 60 : j.durationHours;
        return sum + hours;
      }, 0);
      const r1 = (x: number) => Math.round(x * 10) / 10;
      cells.push({ category, week: w, weekStart: ws, capacityHours: r1(capacityHours), demandHours: r1(demandHours), load: capacityHours ? Math.round((demandHours / capacityHours) * 100) / 100 : demandHours > 0 ? 9.99 : 0 });
    }
  }
  return { weeks: weekStarts, categories, cells };
}
