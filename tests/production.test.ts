import { describe, it, expect } from "vitest";
import { canReportProduction } from "@/lib/roles-and-statuses";
import { userInput } from "@/lib/users";
import { estimateHours } from "@/lib/parts";

describe("üretim girişi yetkisi (mevkiye göre)", () => {
  it("usta her işe, operatör yalnızca kendi makinesindeki işe, çırak hiçbirine giremez", () => {
    expect(canReportProduction({ role: "WORKER", position: "USTA" }, false)).toBe(true);
    expect(canReportProduction({ role: "WORKER", position: "OPERATOR" }, true)).toBe(true);
    expect(canReportProduction({ role: "WORKER", position: "OPERATOR" }, false)).toBe(false);
    expect(canReportProduction({ role: "WORKER", position: "CIRAK" }, true)).toBe(false);
    expect(canReportProduction({ role: "SUPERVISOR", position: "" }, false)).toBe(true);
    expect(canReportProduction({ role: "MANAGER", position: "" }, false)).toBe(false);
  });
});

describe("kullanıcı mevki alanları", () => {
  it("kısmi güncelleme mevkiyi varsayılanla ezmez", () => {
    expect(userInput.partial().parse({ name: "Ali" })).toEqual({ name: "Ali" });
  });
  it("beceriler büyük harfe çevrilir, geçersiz mevki reddedilir", () => {
    expect(userInput.partial().parse({ skills: "lathe, cnc" }).skills).toBe("LATHE,CNC");
    expect(userInput.partial().safeParse({ position: "PATRON" }).success).toBe(false);
  });
});

describe("sipariş süresi tahmini", () => {
  it("karmaşık parça basit parçadan uzun sürer", () => {
    expect(estimateHours(100, 150, 120)).toBeGreaterThan(estimateHours(100, 30, 30));
    expect(estimateHours(120, 30, 30)).toBe(Math.round(30 + 60 / 0.9) / 60); // 97 min, whole minutes
  });
});
