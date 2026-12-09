import { describe, expect, it } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { IMAGE_CREDITS, machinePhoto, partPhoto } from "@/lib/images";

describe("parça ve makine fotoğrafları", () => {
  it("gaz bağlantı parçalarını doğru fotoğrafa eşler", () => {
    expect(partPhoto("Ana kesme vanası gövdesi (300 adet)")).toBe("/images/parts/kesme-vanasi.jpg");
    expect(partPhoto("Gaz vanası gövdesi işleme (400 adet)")).toBe("/images/parts/vana-govdesi.jpg");
    expect(partPhoto("Sıkıştırmalı rakor gövdesi 15 mm")).toBe("/images/parts/sikistirmali-rakor.jpg");
    expect(partPhoto("Pirinç rakor somunu G1/2")).toBe("/images/parts/rakor.jpg");
    expect(partPhoto("Pirinç T bağlantı 1/2\"")).toBe("/images/parts/t-baglanti.jpg");
    expect(partPhoto("Main shut-off valve body DN20 (200 pcs)")).toBe("/images/parts/kesme-vanasi.jpg");
    expect(partPhoto("Brass tee 1/2\"")).toBe("/images/parts/t-baglanti.jpg");
    expect(partPhoto("Union nut G1/2")).toBe("/images/parts/rakor.jpg");
    expect(partPhoto("Burner nozzle M6")).toBe("/images/parts/meme.jpg");
    expect(partPhoto("Shaft A")).toBe("/images/parts/mil.png");
    expect(partPhoto("Box D")).toBe("/images/parts/kutu.jpg");
    expect(partPhoto("ACİL ARIZA: CNC-02")).toBeNull();
  });

  it("makine modeline göre fotoğraf seçer; bulunamayan modeller temsili işaretlenir", () => {
    expect(machinePhoto({ description: "Hermle C 42 U — 5 eksen", category: "CNC" })).toEqual({ src: "/images/machines/hermle-c42.jpg", representative: false });
    expect(machinePhoto({ description: "Star ECAS-32T — kayar otomat", category: "LATHE" })?.representative).toBe(true);
    expect(machinePhoto({ description: null, category: "WELDING" })).toBeNull();
  });

  it("her fotoğrafın dosyası ve kaynak bilgisi var", () => {
    for (const src of Object.keys(IMAGE_CREDITS)) expect(fs.existsSync(path.join("public", src))).toBe(true);
  });
});
