import { describe, expect, it } from "vitest";
import { assignLunchGroups, consume, machinePauses, MINUTE_MS } from "@/lib/shift-calendar";
import { autoPlan, type PlanJob, type PlanMachine, type PlanWorker } from "@/lib/planning-engine";

// 2026-12-14 Pazartesi (yerel saat)
const MON = new Date(2026, 11, 14).getTime();
const at = (day: number, h: number, m = 0) => new Date(2026, 11, 14 + day, h, m).getTime();

const machine = (id: string, over: Partial<PlanMachine> = {}): PlanMachine => ({
  id, name: id, category: "LATHE", isActive: true, operatorsRequired: 1, runsUnattended: false, maxBarDiameter: null,
  efficiency: 1, targetEfficiency: 0.85, maintenanceIntervalHours: 1000, maintenanceMinutes: 60, hoursSinceMaintenance: 0, ...over,
});
const worker = (id: string, over: Partial<PlanWorker> = {}): PlanWorker => ({ id, name: id, position: "OPERATOR", skills: ["LATHE", "CNC"], lunchGroup: "A", ...over });
const job = (id: string, over: Partial<PlanJob> = {}): PlanJob => ({
  id, code: id, priority: "MEDIUM", dueDate: null, category: "LATHE", barDiameter: null, partId: id,
  remainingQty: 60, cycleSeconds: 60, setupMinutes: 30, durationMinutes: 0, predecessorId: null, ...over,
});
const base = { startDay: MON, days: 5, absences: new Set<string>(), blocked: [] };
const usta = worker("usta", { position: "USTA", lunchGroup: "B" });

describe("çalışma takvimi", () => {
  it("molaları atlayarak süre ilerletir", () => {
    // 09:30'dan 60 dk: 10:00–10:15 molası araya girer → 10:45
    const r = consume(at(0, 9, 30), 60, machinePauses(MON, { unattended: false, crewGroups: ["A"] }), at(0, 19));
    expect(r.end).toBe(at(0, 10, 45));
    expect(r.used).toBe(60);
  });

  it("öğle yemeğinde tek gruplu ekip durur, iki gruplu ekip çalışır, otomat hiç durmaz", () => {
    expect(machinePauses(MON, { unattended: false, crewGroups: ["A"] })).toContainEqual([at(0, 12, 45), at(0, 13, 45)]);
    expect(machinePauses(MON, { unattended: false, crewGroups: ["A", "B"] }).some(([s]) => s === at(0, 12, 45))).toBe(false);
    expect(machinePauses(MON, { unattended: true, crewGroups: ["A"] })).toEqual([]);
  });

  it("yemek gruplarını eşit böler, aynı makinedeki ekibi ayırır", () => {
    const people = Array.from({ length: 10 }, (_, i) => ({ id: `w${i}`, preferred: "A" as const, machineId: i < 2 ? "m1" : null }));
    const g = assignLunchGroups(people);
    const a = Array.from(g.values()).filter((x) => x === "A").length;
    expect(a).toBe(5);
    expect(g.get("w0")).not.toBe(g.get("w1"));
  });
});

describe("otomatik planlayıcı", () => {
  it("süre = usta ayarı + adet × çevrim; ayarı usta yapar", () => {
    const r = autoPlan({ ...base, machines: [machine("M1")], workers: [worker("w1"), usta], jobs: [job("J1")] });
    expect(r.chunks).toHaveLength(1);
    const c = r.chunks[0];
    expect(c.setupMinutes).toBe(30);
    expect(c.setupById).toBe("usta");
    expect(c.operatorIds).toEqual(["w1"]);
    // 08:00 + 30 dk ayar + 60 dk iş → 09:30
    expect(c.start).toBe(at(0, 8));
    expect(c.end).toBe(at(0, 9, 30));
  });

  it("karmaşık parça basit parçadan uzun sürer", () => {
    const simple = autoPlan({ ...base, machines: [machine("M1")], workers: [worker("w1"), usta], jobs: [job("S", { cycleSeconds: 30, setupMinutes: 30 })] });
    const complex = autoPlan({ ...base, machines: [machine("M1")], workers: [worker("w1"), usta], jobs: [job("C", { cycleSeconds: 120, setupMinutes: 90 })] });
    expect(complex.chunks[0].end - complex.chunks[0].start).toBeGreaterThan(simple.chunks[0].end - simple.chunks[0].start);
  });

  it("verim hedefin altındaysa iş uzar ve uyarı verilir", () => {
    const ok = autoPlan({ ...base, machines: [machine("M1", { efficiency: 1 })], workers: [worker("w1"), usta], jobs: [job("J1", { setupMinutes: 0 })] });
    const low = autoPlan({ ...base, machines: [machine("M1", { efficiency: 0.5 })], workers: [worker("w1"), usta], jobs: [job("J1", { setupMinutes: 0 })] });
    expect(low.chunks[0].end).toBeGreaterThan(ok.chunks[0].end);
    expect(low.warnings.some((w) => w.type === "LOW_EFFICIENCY")).toBe(true);
  });

  it("operasyon sırası: ikinci operasyon birincisi bitmeden başlamaz", () => {
    const r = autoPlan({
      ...base,
      machines: [machine("T1"), machine("C1", { category: "CNC" })],
      workers: [worker("w1"), worker("w2"), usta],
      jobs: [job("OP10"), job("OP20", { category: "CNC", predecessorId: "OP10", partId: "OP10" })],
    });
    const op10 = r.chunks.find((c) => c.workOrderId === "OP10")!;
    const op20 = r.chunks.find((c) => c.workOrderId === "OP20")!;
    expect(op20.start).toBeGreaterThanOrEqual(op10.end);
  });

  it("bir günde bitmeyen iş ertesi gün aynı makinede devam eder; her parça tek günde kalır", () => {
    const r = autoPlan({ ...base, machines: [machine("M1")], workers: [worker("w1"), usta], jobs: [job("BIG", { remainingQty: 900 })] });
    expect(r.chunks.length).toBeGreaterThan(1);
    for (const c of r.chunks) {
      expect(new Date(c.start).getDate()).toBe(new Date(c.end - 1).getDate());
      expect(new Date(c.end).getHours() * 60 + new Date(c.end).getMinutes()).toBeLessThanOrEqual(19 * 60);
    }
    expect(r.chunks.slice(1).every((c) => c.setupMinutes === 0)).toBe(true);
  });

  it("gelmeyen operatör yerine başkası atanır; kimse yoksa makine o gün çalışmaz", () => {
    const absences = new Set([`w1:${MON}`]);
    const r = autoPlan({ ...base, absences, machines: [machine("M1")], workers: [worker("w1"), worker("w2"), usta], jobs: [job("J1")] });
    expect(r.chunks[0].operatorIds).toEqual(["w2"]);
    const none = autoPlan({ ...base, absences, machines: [machine("M1")], workers: [worker("w1"), usta], jobs: [job("J1")] });
    expect(none.chunks[0].start).toBeGreaterThanOrEqual(at(1, 8));
    expect(none.warnings.some((w) => w.type === "NO_CREW")).toBe(true);
  });

  it("iki operatör gereken makine tek kişiyle çalışmaz", () => {
    const r = autoPlan({ ...base, machines: [machine("M1", { operatorsRequired: 2 })], workers: [worker("w1"), usta], jobs: [job("J1")] });
    expect(r.chunks).toHaveLength(0);
  });

  it("bakım zamanı gelince yük düşükse günün son saatinde bakım yapılır", () => {
    const r = autoPlan({ ...base, machines: [machine("M1", { hoursSinceMaintenance: 50, maintenanceIntervalHours: 40, maintenanceMinutes: 45 })], workers: [worker("w1"), usta], jobs: [job("J1")] });
    const m = r.maintenance.find((x) => x.type === "PLANNED")!;
    expect(m.start).toBe(at(0, 18, 15));
    expect(m.end).toBe(at(0, 19));
  });

  it("yoğunlukta bakım ertelenir, sınırdan sonra günün son saatinde yapılır", () => {
    const busy = Array.from({ length: 6 }, (_, i) => job(`J${i}`, { remainingQty: 600 }));
    const r = autoPlan({ ...base, machines: [machine("M1", { hoursSinceMaintenance: 41, maintenanceIntervalHours: 40 })], workers: [worker("w1"), usta], jobs: busy });
    const postponed = r.warnings.find((w) => w.type === "MAINTENANCE_POSTPONED")!;
    expect(postponed).toBeDefined();
    const planned = r.maintenance.find((x) => x.type === "PLANNED")!;
    expect(planned.start).toBeGreaterThan(postponed.day!);
    expect(new Date(planned.end).getHours()).toBe(19);
    expect(r.maintenance.some((x) => x.type === "BREAKDOWN")).toBe(false);
  });

  it("bakımı çok geciken makine arıza verir (2 saat duruş)", () => {
    const r = autoPlan({ ...base, machines: [machine("M1", { hoursSinceMaintenance: 61, maintenanceIntervalHours: 40 })], workers: [worker("w1"), usta], jobs: [job("A")] });
    const bd = r.maintenance.find((x) => x.type === "BREAKDOWN")!;
    expect(bd.end - bd.start).toBe(120 * MINUTE_MS);
    expect(r.chunks.every((c) => c.end <= bd.start || c.start >= bd.end)).toBe(true);
  });

  it("çubuk çapı makine kapasitesini aşan iş o makineye verilmez", () => {
    const r = autoPlan({
      ...base,
      machines: [machine("ECAS20", { maxBarDiameter: 20 }), machine("INDEX", { maxBarDiameter: 65 })],
      workers: [worker("w1"), worker("w2"), usta],
      jobs: [job("BIGBAR", { barDiameter: 40 })],
    });
    expect(r.chunks.every((c) => c.machineId === "INDEX")).toBe(true);
  });

  it("ayar süresi ustanın meşgul olduğu saatle çakışmaz", () => {
    const r = autoPlan({ ...base, machines: [machine("M1"), machine("M2")], workers: [worker("w1"), worker("w2"), usta], jobs: [job("A"), job("B")] });
    const [a, b] = r.chunks;
    const aSetupEnd = a.start + a.setupMinutes * MINUTE_MS;
    expect(b.start).toBeGreaterThanOrEqual(aSetupEnd);
  });
});

describe("bakım/arıza sınırları", () => {
  it("ayar ve üretim arıza duruşunun üzerinden geçmez", () => {
    const r = autoPlan({ ...base, machines: [machine("M1", { hoursSinceMaintenance: 61, maintenanceIntervalHours: 40 })], workers: [worker("w1"), usta], jobs: [job("A", { remainingQty: 900 })] });
    const bd = r.maintenance.find((x) => x.type === "BREAKDOWN")!;
    expect(r.chunks.length).toBeGreaterThan(1);
    expect(r.chunks.every((c) => c.end <= bd.start || c.start >= bd.end)).toBe(true);
  });
});
