import { describe, it, expect } from "vitest";
import { detectConflicts, overlaps } from "@/lib/conflicts";
import { changeKind } from "@/lib/changes";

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
