import { describe, it, expect } from "vitest";
import { detectConflicts, overlaps } from "@/lib/schedule-conflicts";
import { changeKind } from "@/lib/schedule-changes";

const H = 3600_000, b = Date.UTC(2026, 0, 5, 5);
const d = (h: number) => new Date(b + h * H);
const machines = [{ id: "m1", name: "CNC-001" }, { id: "m2", name: "CNC-002" }];

describe("çakışma", () => {
  it("uç uca değmek çakışma değil", () => expect(overlaps(d(0), d(2), d(2), d(4))).toBe(false));
  it("aynı makinede örtüşme tespit edilir ve öneri üretilir", () => {
    const c = detectConflicts([{ id: "a", machineId: "m1", startTime: d(0), endTime: d(3) }, { id: "b", machineId: "m1", startTime: d(2), endTime: d(4) }], [], machines);
    expect(c).toHaveLength(1);
    expect(c[0].type).toBe("OVERLAP");
    expect(c[0].suggestions[0].machineId).toBe("m2");
  });
  it("bakım örtüşmesi ve kaldırılan atamalar", () => {
    const m = [{ id: "x", machineId: "m1", startTime: d(1), endTime: d(9) }];
    expect(detectConflicts([{ id: "a", machineId: "m1", startTime: d(0), endTime: d(2) }], m)[0].type).toBe("MAINTENANCE");
    expect(detectConflicts([{ id: "a", machineId: "m1", startTime: d(0), endTime: d(2), isRemoved: true }], m)).toHaveLength(0);
  });
  it("değişiklik işaretleri", () => {
    expect(changeKind({ machineId: "m1", startTime: d(0), endTime: d(1) })).toBe("NEW");
    expect(changeKind({ machineId: "m2", startTime: d(0), endTime: d(1), lastApprovedMachineId: "m1", lastApprovedStartTime: d(0), lastApprovedEndTime: d(1) })).toBe("MODIFIED");
  });
});

describe("atölye çakışmaları (operatör, izin, rota sırası, çubuk çapı)", () => {
  const ms = [{ id: "m1", name: "PRESS-01", operatorsRequired: 2 }, { id: "m2", name: "LATHE-01", maxBarDiameter: 20 }];
  const types = (c: { type: string }[]) => c.map((x) => x.type).sort();
  it("eksik operatör STAFF olarak raporlanır", () => {
    expect(types(detectConflicts([{ id: "a", machineId: "m1", startTime: d(0), endTime: d(2), operatorIds: ["u1"] }], [], ms))).toEqual(["STAFF"]);
  });
  it("aynı operatör aynı anda iki makinede olamaz", () => {
    const c = detectConflicts([
      { id: "a", machineId: "m1", startTime: d(0), endTime: d(2), operatorIds: ["u1", "u2"] },
      { id: "b", machineId: "m2", startTime: d(1), endTime: d(3), operatorIds: ["u1"] },
    ], [], ms);
    expect(types(c)).toEqual(["OPERATOR"]);
  });
  it("izinli operatöre iş verilemez", () => {
    const c = detectConflicts([{ id: "a", machineId: "m2", startTime: d(0), endTime: d(2), operatorIds: ["u1"] }], [], ms, [], { absences: [{ userId: "u1", date: d(0) }] });
    expect(types(c)).toEqual(["ABSENCE"]);
  });
  it("sonraki operasyon öncekinden önce başlayamaz", () => {
    const c = detectConflicts([
      { id: "a", workOrderId: "op10", machineId: "m2", startTime: d(0), endTime: d(4) },
      { id: "b", workOrderId: "op20", predecessorWorkOrderId: "op10", machineId: "m1", startTime: d(2), endTime: d(3) },
    ], [], [{ id: "m1", name: "CNC" }, { id: "m2", name: "LATHE" }]);
    expect(types(c)).toEqual(["SEQUENCE"]);
  });
  it("çubuk çapı makine kapasitesini aşarsa makine tipi çakışması", () => {
    expect(types(detectConflicts([{ id: "a", machineId: "m2", startTime: d(0), endTime: d(1), requiredDiameter: 40 }], [], ms))).toEqual(["MACHINE_TYPE"]);
  });
});

describe("deactivated employee still planned (INACTIVE)", () => {
  const people = [{ id: "ali", name: "Ali Yıldız" }, { id: "elif", name: "Elif Öztürk" }];
  const job = (over: object = {}) => ({ id: "a", machineId: "m1", startTime: d(10), endTime: d(12), label: "WO-1", operatorIds: ["ali"], ...over });
  const inactive = (list: ReturnType<typeof job>[], now = d(0)) =>
    detectConflicts(list, [], machines, undefined, { people, inactiveIds: ["ali"], now }).filter((c) => c.type === "INACTIVE");

  it("a future job of a deactivated operator is reported with the person's name", () => {
    const c = inactive([job()]);
    expect(c).toHaveLength(1);
    expect(c[0].message).toContain("Ali Yıldız");
    expect(c[0].assignmentIds).toEqual(["a"]);
  });
  it("a finished job in the past is history, not a conflict", () => expect(inactive([job()], d(13))).toHaveLength(0));
  it("a deactivated setter is reported too", () => expect(inactive([job({ operatorIds: ["elif"], setupById: "ali" })])).toHaveLength(1));
  it("active people raise nothing", () => expect(inactive([job({ operatorIds: ["elif"] })])).toHaveLength(0));
  it("a removed assignment is ignored", () => expect(inactive([job({ isRemoved: true })])).toHaveLength(0));
});
