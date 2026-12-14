/** FR-01 / FR-02: iş emri doğrulama ve CSV içe aktarma (Lab 5 TC-01, TC-02; Excel WorkOrders sayfası). */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, it, expect } from "vitest";
import { parseWorkOrderCsv, workOrderInput } from "@/lib/work-orders";

const sample = readFileSync(join(__dirname, "fixtures", "work-orders-sample.csv"), "utf8");
const HEADER = "WorkOrderID,ProductType,Quantity,EstimatedMinutes,Priority,DueDate,RequiredMachineType";

describe("iş emri doğrulama (FR-01)", () => {
  it("Lab5 TC-01: geçerli iş emri kabul edilir", () => {
    const r = workOrderInput.safeParse({ code: "WO-01", description: "P-01", quantity: 10, durationHours: 2, priority: "MEDIUM", dueDate: "2026-11-15" });
    expect(r.success).toBe(true);
  });

  it("Lab5 TC-02: miktar 0 ve süre −1 reddedilir, her iki alan için hata döner", () => {
    const r = workOrderInput.safeParse({ code: "WO-INV", description: "x", quantity: 0, durationHours: -1 });
    expect(r.success).toBe(false);
    const fields = r.success ? [] : r.error.issues.map((i) => i.path[0]);
    expect(fields).toEqual(expect.arrayContaining(["quantity", "durationHours"]));
  });

  it("partial güncelleme önceliği varsayılana sıfırlamaz", () => {
    const r = workOrderInput.partial().parse({ description: "yeni" });
    expect(r).not.toHaveProperty("priority");
  });

  it("yalnızca tarih verilen teslim tarihi günün sonudur", () => {
    const r = workOrderInput.parse({ code: "A", description: "B", durationHours: 1, dueDate: "2026-11-03" });
    expect(r.dueDate!.getDate()).toBe(3);
    expect(r.dueDate!.getHours()).toBe(23);
  });
});

describe("CSV içe aktarma (FR-02)", () => {
  it("Excel örnek WorkOrders sayfasının 8 satırını okur; tanımsız tip (Packaging) uyarıdır", () => {
    const { rows, errors, warnings } = parseWorkOrderCsv(sample);
    expect(errors).toEqual([]);
    expect(rows).toHaveLength(8);
    expect(warnings.map((w) => w.row)).toEqual([5, 8]); // WO-1004 ve WO-1007
    const wo1002 = rows.find((r) => r.code === "WO-1002")!;
    expect(wo1002).toMatchObject({ description: "Bracket B", quantity: 200, durationHours: 1.5, priority: "MEDIUM", machineCategory: "PRESS" });
    expect(rows.find((r) => r.code === "WO-1003")!.priority).toBe("URGENT");
    expect(rows.find((r) => r.code === "WO-1004")!.machineCategory).toBeUndefined();
  });

  it("Türkçe Excel'in noktalı virgül ayırıcısını ve tırnaklı alanları destekler", () => {
    const csv = `${HEADER.replaceAll(",", ";")}\nWO-9;"Mil; uzun";5;45;Acil;2026-12-10;CNC`;
    const { rows, errors } = parseWorkOrderCsv(csv);
    expect(errors).toEqual([]);
    expect(rows[0]).toMatchObject({ code: "WO-9", description: "Mil; uzun", durationHours: 0.75, priority: "URGENT" });
  });

  it("hatalı satırlar satır numarasıyla raporlanır, geçerli satırlar ayrı tutulur", () => {
    const csv = [HEADER, "WO-1,A,10,60,High,2026-12-10,CNC", "WO-2,B,0,-5,High,2026-12-10,CNC", "WO-3,C,1,30,Çok acil,2026-12-10,CNC", "WO-1,D,1,30,Low,2026-12-10,CNC"].join("\n");
    const { rows, errors } = parseWorkOrderCsv(csv);
    expect(rows.map((r) => r.code)).toEqual(["WO-1"]);
    expect(errors.filter((e) => e.row === 3).map((e) => e.field).sort()).toEqual(["durationHours", "quantity"]);
    expect(errors.some((e) => e.row === 4 && e.field === "Priority")).toBe(true);
    expect(errors.some((e) => e.row === 5 && e.message.includes("tekrar"))).toBe(true);
  });

  it("eksik sütun veya boş dosya reddedilir", () => {
    expect(parseWorkOrderCsv("").errors[0].message).toBe("File is empty");
    expect(parseWorkOrderCsv("WorkOrderID,ProductType\nWO-1,A").errors[0].message).toContain("EstimatedMinutes");
  });
});
