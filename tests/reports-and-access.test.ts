/** FR-09 rapor hesapları ve NFR-04 sayfa erişim kuralları. */
import { describe, it, expect } from "vitest";
import { delayedWorkOrders, machineUtilization } from "@/lib/reports";
import { canAccessPath, isEditableSchedule, seesApprovedOnly } from "@/lib/roles-and-statuses";

const at = (h: number) => new Date(Date.UTC(2026, 10, 3) + h * 3600_000);

describe("makine kullanımı (FR-09)", () => {
  const machines = [{ id: "m1", name: "CNC-01" }, { id: "m2", name: "PRESS-01" }];
  const shifts = [{ startTime: at(8), endTime: at(16) }, { startTime: at(16), endTime: at(24), isStaffed: false }];

  it("planlı saat / (personelli vardiya − bakım)", () => {
    const rows = machineUtilization(
      machines,
      [{ machineId: "m1", startTime: at(8), endTime: at(12) }, { machineId: "m1", startTime: at(12), endTime: at(14), isRemoved: true }],
      [{ machineId: "m2", startTime: at(8), endTime: at(12) }],
      shifts, at(0), at(24),
    );
    expect(rows[0]).toMatchObject({ plannedHours: 4, availableHours: 8, percent: 50 });
    expect(rows[1]).toMatchObject({ plannedHours: 0, availableHours: 4, percent: 0 });
  });

  it("pencere dışındaki kısım sayılmaz", () => {
    const [r] = machineUtilization([machines[0]], [{ machineId: "m1", startTime: at(-2), endTime: at(10) }], [], [], at(0), at(24));
    expect(r.plannedHours).toBe(10);
  });
});

describe("geciken işler (FR-09)", () => {
  const now = at(12);
  const wos = [
    { id: "a", status: "SCHEDULED", dueDate: at(10) },  // geçti
    { id: "b", status: "SCHEDULED", dueDate: at(20) },  // plan bitişi 22 → gecikecek
    { id: "c", status: "DELAYED", dueDate: null },      // şef bildirdi
    { id: "d", status: "COMPLETED", dueDate: at(1) },   // tamamlandı, sayılmaz
    { id: "e", status: "SCHEDULED", dueDate: at(30) },  // zamanında
  ];
  it("nedenleriyle listelenir", () => {
    const r = delayedWorkOrders(wos, new Map([["b", at(22)], ["e", at(25)]]), now);
    expect(r.map((x) => [x.workOrder.id, x.reason])).toEqual([["a", "OVERDUE"], ["b", "PLANNED_LATE"], ["c", "REPORTED"]]);
  });
});

describe("rol erişimi (FR-10, NFR-04)", () => {
  it("yetkisiz sayfalar reddedilir", () => {
    expect(canAccessPath("WORKER", "/users")).toBe(false);
    expect(canAccessPath("SUPERVISOR", "/work-orders")).toBe(false);
    expect(canAccessPath("MAINTENANCE", "/schedules")).toBe(false);
    expect(canAccessPath("WORKER", "/reports")).toBe(false);
    expect(canAccessPath(undefined, "/machines")).toBe(false);
  });
  it("FR-05/FR-08/FR-09: ilgili roller kendi sayfalarına erişir", () => {
    expect(canAccessPath("MAINTENANCE", "/machines")).toBe(true);
    expect(canAccessPath("SUPERVISOR", "/schedules")).toBe(true);
    expect(canAccessPath("SUPERVISOR", "/schedules/abc")).toBe(true);
    expect(canAccessPath("MANAGER", "/reports")).toBe(true);
    expect(canAccessPath("WORKER", "/work-orders/abc")).toBe(true); // görev adımları
  });
  it("taslak görünürlüğü ve düzenlenebilirlik", () => {
    expect(seesApprovedOnly("SUPERVISOR")).toBe(true);
    expect(seesApprovedOnly("PLANNER")).toBe(false);
    expect(isEditableSchedule("REJECTED")).toBe(true);
    expect(isEditableSchedule("APPROVED")).toBe(false);
    expect(isEditableSchedule("SUPERSEDED")).toBe(false);
  });
});
