import { describe, expect, it } from "vitest";
import { judge, promiseDate, RISK_LOAD, RISK_SLACK_HOURS } from "@/lib/feasibility";
import { machineReliability } from "@/lib/reports";
import { autoPlan, type PlanJob, type PlanMachine, type PlanWorker } from "@/lib/planning-engine";
import { partInput, stockInput } from "@/lib/parts";

const H = 3600_000;
const due = new Date(2026, 11, 18, 19).getTime();
const ok = { materialOk: true, bottleneckLoad: 0.5 };

// BR-09 karar tablosu ve sınır değerleri
describe("BR-09 order feasibility verdict", () => {
  it("not feasible when it does not fit or finishes after the due date", () => {
    expect(judge(null, due, ok)).toBe("NOT_FEASIBLE");
    expect(judge(due + 60_000, due, ok)).toBe("NOT_FEASIBLE");
  });
  it("exactly on the due date is not late, but has no slack → risky", () => {
    expect(judge(due, due, ok)).toBe("RISKY");
  });
  it("slack boundary is 24 h: 23 h 59 min risky, 24 h feasible", () => {
    expect(judge(due - RISK_SLACK_HOURS * H + 60_000, due, ok)).toBe("RISKY");
    expect(judge(due - RISK_SLACK_HOURS * H, due, ok)).toBe("FEASIBLE");
  });
  it("missing raw material or a ≥95% bottleneck makes an on-time order risky", () => {
    const early = due - 72 * H;
    expect(judge(early, due, { ...ok, materialOk: false })).toBe("RISKY");
    expect(judge(early, due, { ...ok, bottleneckLoad: RISK_LOAD })).toBe("RISKY");
    expect(judge(early, due, { ...ok, bottleneckLoad: RISK_LOAD - 0.01 })).toBe("FEASIBLE");
  });
  it("promise date is the end of the finishing shift (19:00)", () => {
    expect(promiseDate(new Date(2026, 11, 16, 10, 30).getTime())).toBe(new Date(2026, 11, 16, 19).getTime());
  });
});

describe("MTBF / MTTR", () => {
  it("computes from real breakdowns inside the window", () => {
    const from = new Date(2026, 10, 30), to = new Date(2026, 11, 5); // Mon–Fri = 5 workdays = 55 h
    const b = (d: number, h: number) => ({ machineId: "m1", startTime: new Date(2026, 11, d, 10), endTime: new Date(2026, 11, d, 10 + h) });
    const [r, none] = machineReliability([{ id: "m1", name: "PRESS-01" }, { id: "m2", name: "LATHE-01" }], [b(1, 3), b(3, 2)], from, to);
    expect(r).toMatchObject({ failures: 2, downtimeHours: 5, operatingHours: 55, mtbfHours: 25, mttrHours: 2.5 });
    expect(none).toMatchObject({ failures: 0, mtbfHours: null, mttrHours: null });
  });
});

describe("overtime scenarios in the planner", () => {
  const MON = new Date(2026, 11, 14).getTime();
  const m: PlanMachine = { id: "L1", name: "L1", category: "LATHE", isActive: true, operatorsRequired: 1, runsUnattended: false, maxBarDiameter: null, efficiency: 1, targetEfficiency: 0.85, maintenanceIntervalHours: 1000, maintenanceMinutes: 60, hoursSinceMaintenance: 0 };
  const workers: PlanWorker[] = [
    { id: "u", name: "u", position: "USTA", skills: [], lunchGroup: "B" },
    { id: "o", name: "o", position: "OPERATOR", skills: ["LATHE"], lunchGroup: "A" },
  ];
  const job: PlanJob = { id: "J", code: "J", priority: "MEDIUM", dueDate: null, category: "LATHE", barDiameter: null, partId: "p", remainingQty: 600, cycleSeconds: 60, setupMinutes: 30, durationMinutes: 0, predecessorId: null };
  const base = { startDay: MON, days: 5, machines: [m], workers, jobs: [job], absences: new Set<string>(), blocked: [] };

  it("+2 h per day finishes a long job earlier and reports the finish time", () => {
    const normal = autoPlan(base).finishes.J!;
    const extra = autoPlan({ ...base, overtime: { extraMinutes: 120 } }).finishes.J!;
    expect(extra).toBeLessThan(normal);
  });
});

describe("part and stock validation", () => {
  it("requires at least one operation and a positive cycle", () => {
    expect(partInput.safeParse({ code: "P-9", name: "x", material: "brass", operations: [] }).success).toBe(false);
    expect(partInput.safeParse({ code: "P-9", name: "x", material: "brass", operations: [{ name: "Turn", machineCategory: "LATHE", cycleSeconds: 0, setupMinutes: 10 }] }).success).toBe(false);
    expect(partInput.safeParse({ code: "P-9", name: "x", material: "brass", operations: [{ name: "Turn", machineCategory: "LATHE", cycleSeconds: "30", setupMinutes: "10" }] }).success).toBe(true);
  });
  it("rejects negative stock quantities", () => {
    expect(stockInput.safeParse({ code: "B", material: "brass", quantity: -1 }).success).toBe(false);
  });
});
