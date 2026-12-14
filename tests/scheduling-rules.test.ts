/**
 * Ders belgelerindeki kurallar ve test senaryoları:
 *  - Excel "Conflict_Test_Cases" TC-01..TC-03 (Factory_Scheduling_Example_Data.xlsx)
 *  - Lab 5 TC-03 (çakışma), TC-04 (bakım etkisi), SC-02 (vardiya sınırı)
 *  - BR-01, BR-02, BR-03, FR-03 makine tipi
 */
import { describe, it, expect } from "vitest";
import { detectConflicts, findNextValidSlot, fitsShift, type ShiftLike } from "@/lib/schedule-conflicts";

// Excel tarihleri: 2026-11-03 (Salı). Yerel saat (Europe/Istanbul, UTC+3) yerine UTC kullanılır; kurallar saat diliminden bağımsızdır.
const at = (day: 3 | 4 | 5, h: number) => new Date(Date.UTC(2026, 10, day, 0) + h * 3600_000);

const machines = [
  { id: "M-01", name: "CNC-01", category: "CNC" },
  { id: "M-02", name: "CNC-02", category: "CNC" },
  { id: "M-03", name: "PRESS-01", category: "PRESS" },
  { id: "M-04", name: "PRESS-02", category: "PRESS" },
];
const shifts: ShiftLike[] = [
  { id: "S-01", name: "Sabah", startTime: at(3, 8), endTime: at(3, 16) },
  { id: "S-02", name: "Akşam", startTime: at(3, 16), endTime: at(3, 24) },
  { id: "S-03", name: "Gece", startTime: at(4, 0), endTime: at(4, 8) },
  { id: "S-04", name: "Sabah", startTime: at(4, 8), endTime: at(4, 16) },
];
const maintenance = [
  { id: "MT-001", machineId: "M-04", startTime: at(3, 8), endTime: at(3, 16), description: "Hydraulic service" },
  { id: "MT-002", machineId: "M-02", startTime: at(4, 12), endTime: at(4, 14), description: "Tool inspection" },
];
const A001 = { id: "A-001", workOrderId: "WO-1001", machineId: "M-01", startTime: at(3, 8), endTime: at(3, 10), label: "WO-1001", requiredCategory: "CNC" };

const types = (cs: ReturnType<typeof detectConflicts>) => cs.map((c) => c.type).sort();

describe("Excel Conflict_Test_Cases", () => {
  it("TC-01: WO-1006 M-01'de A-001 ile çakışır → OVERLAP", () => {
    const tc = { id: "TC-01", machineId: "M-01", startTime: at(3, 9), endTime: at(3, 10.5), label: "WO-1006", requiredCategory: "CNC" };
    const c = detectConflicts([A001, tc], maintenance, machines, shifts);
    expect(types(c)).toEqual(["OVERLAP"]);
    expect(c[0].assignmentIds).toEqual(["A-001", "TC-01"]);
  });

  it("TC-02: WO-1008 M-04'te MT-001 bakımı sırasında → MAINTENANCE", () => {
    const tc = { id: "TC-02", machineId: "M-04", startTime: at(3, 8), endTime: at(3, 9.5), label: "WO-1008", requiredCategory: "PRESS" };
    const c = detectConflicts([tc], maintenance, machines, shifts);
    expect(types(c)).toEqual(["MAINTENANCE"]);
    expect(c[0].maintenanceId).toBe("MT-001");
  });

  it("TC-03: WO-1005 M-03'te 15:00–17:30 → S-01 bitişini (16:00) aşar → SHIFT", () => {
    const tc = { id: "TC-03", machineId: "M-03", startTime: at(3, 15), endTime: at(3, 17.5), label: "WO-1005", requiredCategory: "PRESS" };
    const c = detectConflicts([tc], maintenance, machines, shifts);
    expect(types(c)).toEqual(["SHIFT"]);
    expect(c[0].message).toContain("Sabah");
  });

  it("geçerli Excel taslağı (A-001, A-002, A-003) çakışmasızdır", () => {
    const draft = [
      A001,
      { id: "A-002", machineId: "M-02", startTime: at(3, 8), endTime: at(3, 11), requiredCategory: "CNC" },
      { id: "A-003", machineId: "M-03", startTime: at(3, 10), endTime: at(3, 11.5), requiredCategory: "PRESS" },
    ];
    expect(detectConflicts(draft, maintenance, machines, shifts)).toEqual([]);
  });
});

describe("Lab 5 senaryoları", () => {
  it("SC-02: vardiya 16:00'da bitiyor, 2 saatlik iş 15:00'te başlıyor → vardiya sınırı uyarısı", () => {
    expect(fitsShift(at(3, 15), at(3, 17), shifts)).toBe(false);
    expect(fitsShift(at(3, 14), at(3, 16), shifts)).toBe(true); // uç uca sığar
  });

  it("TC-04: WO-03 CNC-01'de 10:00–12:00, 11:00–12:00 bakımı eklenince etkilenir", () => {
    const wo3 = { id: "WO-03", machineId: "M-01", startTime: at(3, 10), endTime: at(3, 12) };
    const pm = { id: "PM-01", machineId: "M-01", startTime: at(3, 11), endTime: at(3, 12) };
    expect(types(detectConflicts([wo3], [pm], machines, shifts))).toEqual(["MAINTENANCE"]);
  });

  it("personelsiz vardiya kullanılamaz", () => {
    const unstaffed = shifts.map((s) => (s.id === "S-02" ? { ...s, isStaffed: false } : s));
    expect(fitsShift(at(3, 17), at(3, 18), unstaffed)).toBe(false);
  });

  it("vardiya tanımlı değilse vardiya kuralı uygulanmaz (geriye uyumluluk)", () => {
    expect(fitsShift(at(3, 15), at(3, 20), [])).toBe(true);
  });
});

describe("makine tipi uyumu (FR-03)", () => {
  it("CNC işi pres makinesine atanırsa MACHINE_TYPE çakışması ve uygun makine önerisi", () => {
    const a = { id: "X", machineId: "M-03", startTime: at(3, 12), endTime: at(3, 13), label: "WO-1003", requiredCategory: "CNC" };
    const c = detectConflicts([a], maintenance, machines, shifts);
    expect(types(c)).toEqual(["MACHINE_TYPE"]);
    const targets = c[0].suggestions.map((s) => s.machineId);
    expect(targets.length).toBeGreaterThan(0);
    for (const t of targets) expect(["M-01", "M-02"]).toContain(t);
  });

  it("tipsiz iş her makineye atanabilir", () => {
    const a = { id: "X", machineId: "M-03", startTime: at(3, 12), endTime: at(3, 13), requiredCategory: null };
    expect(detectConflicts([a], [], machines, shifts)).toEqual([]);
  });
});

describe("öneriler kurallara uyar", () => {
  it("vardiya aşan iş için öneri, işi tek vardiyaya sığdırır", () => {
    const tc = { id: "TC-03", machineId: "M-03", startTime: at(3, 15), endTime: at(3, 17.5), label: "WO-1005", requiredCategory: "PRESS" };
    const [c] = detectConflicts([tc], maintenance, machines, shifts);
    expect(c.suggestions.length).toBeGreaterThan(0);
    for (const s of c.suggestions) {
      expect(fitsShift(s.startTime, s.endTime, shifts)).toBe(true);
      expect(detectConflicts([{ ...tc, machineId: s.machineId, startTime: s.startTime, endTime: s.endTime }], maintenance, machines, shifts)).toEqual([]);
    }
  });

  it("findNextValidSlot bakım ve dolu aralığı atlayıp vardiyaya sığan ilk zamanı bulur", () => {
    // M-02: 12:00–14:00 bakım (4 Kasım), 08:00–12:00 dolu → 3 saatlik iş en erken 4 Kasım 16:00'dan sonra sığmaz (S-04 bitiyor), yani null
    const busy = [{ id: "B", machineId: "M-02", startTime: at(4, 8), endTime: at(4, 12) }];
    expect(findNextValidSlot("M-02", +at(4, 8), 3 * 3600_000, busy, maintenance, shifts)).toBeNull();
    // 2 saatlik iş 14:00'te sığar
    expect(findNextValidSlot("M-02", +at(4, 8), 2 * 3600_000, busy, maintenance, shifts)).toBe(+at(4, 14));
  });

  it("kaldırılan atamalar çakışma üretmez", () => {
    const tc = { id: "TC-01", machineId: "M-01", startTime: at(3, 9), endTime: at(3, 10.5), isRemoved: true };
    expect(detectConflicts([A001, tc], [], machines, shifts)).toEqual([]);
  });
});
