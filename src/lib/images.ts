/**
 * Makine ve parça fotoğrafları (public/images). Parça ve genel makine fotoğrafları Wikimedia Commons kaynaklı,
 * serbest lisanslıdır; CC BY / CC BY-SA yazar ve lisans belirtilmesini ister, bu yüzden kaynakça uygulamada gösterilir.
 * Model fotoğrafları (Hermle, Star, Index, Victor) üreticilerin telifli tanıtım görselleridir: yalnızca bu ders
 * projesinde yerel kullanım içindir, proje herkese açık yayınlanacaksa üreticiden izin alınmalıdır.
 */

export interface ImageCredit { author: string; license: string; source?: string }

export const IMAGE_CREDITS: Record<string, ImageCredit> = {
  "/images/machines/hermle-c42.jpg": { author: "Maschinenfabrik Berthold Hermle AG", license: "Manufacturer promotional photo", source: "https://www.hermle.de/c42_en" },
  "/images/machines/hermle-c32.jpg": { author: "Maschinenfabrik Berthold Hermle AG", license: "Manufacturer promotional photo", source: "https://www.hermle.de/c32_en" },
  "/images/machines/star-ecas-20.png": { author: "Star Micronics", license: "Manufacturer promotional photo (provided by user)" },
  "/images/machines/index-abc-65.png": { author: "INDEX-Werke", license: "Manufacturer promotional photo (provided by user)" },
  "/images/machines/victor-vturn-np20.jpg": { author: "Victor Taichung", license: "Manufacturer promotional photo", source: "https://www.directindustry.com/prod/victor/product-7411-2158085.html" },
  "/images/machines/lathe-4.jpg": { author: "Zhejiang Balford Mechatronics Co., Ltd.", license: "CC BY-SA 4.0", source: "https://commons.wikimedia.org/wiki/File:CNC_lathe_in_a_machine_shop.jpg" },
  "/images/machines/press-1.jpg": { author: "JMTUSA", license: "CC BY-SA 4.0", source: "https://commons.wikimedia.org/wiki/File:JMT_JM-S_Press_Brake.jpg" },
  "/images/machines/press-2.jpg": { author: "OneWayDesignStudios", license: "CC BY-SA 4.0", source: "https://commons.wikimedia.org/wiki/File:Press_Brakes.jpg" },
  "/images/parts/t-baglanti.jpg": { author: "Torsten Bätge, Hamburg", license: "CC BY-SA 3.0", source: "https://commons.wikimedia.org/wiki/File:1-1111_T-Stueck_messing_typ_3130.jpg" },
  "/images/parts/rakor.jpg": { author: "Plumberapple", license: "CC BY 3.0", source: "https://commons.wikimedia.org/wiki/File:Brass_Crimp_Fittings.JPG" },
  "/images/parts/sikistirmali-rakor.jpg": { author: "Tomwsulcer", license: "CC BY-SA 3.0", source: "https://commons.wikimedia.org/wiki/File:PEX_compression_connectors.jpg" },
  "/images/parts/vana-govdesi.jpg": { author: "Mike1024", license: "Public domain", source: "https://commons.wikimedia.org/wiki/File:Compression_fitting_isolating_valve_15mm_screwdriver_turn.jpg" },
  "/images/parts/hortum-ucu.png": { author: "Candm503", license: "CC BY-SA 4.0", source: "https://commons.wikimedia.org/wiki/File:Stainless_hose_fittings_different_shapes_and_sizes.png" },
  "/images/parts/kesme-vanasi.jpg": { author: "Kentg1026", license: "CC0", source: "https://commons.wikimedia.org/wiki/File:CORPORATION_STOP_-_COMPRESSION.jpg" },
  "/images/parts/meme.jpg": { author: "Dan Bollinger", license: "CC BY-SA 4.0", source: "https://commons.wikimedia.org/wiki/File:Brass_water_nozzle.jpg" },
  "/images/parts/braket.jpg": { author: "Fructibus", license: "CC0", source: "https://commons.wikimedia.org/wiki/File:Gray_angle_bracket_-_12.5_cm_-_A.jpg" },
  "/images/parts/mil.png": { author: "Sebastian Hirnschall (planex2d.org)", license: "CC BY-SA 4.0", source: "https://commons.wikimedia.org/wiki/File:Shaft_in_two_V-blocks_on_a_surface_plate,_3D_CAD_model.png" },
  "/images/parts/kutu.jpg": { author: "MrBeastRapper", license: "CC BY-SA 4.0", source: "https://commons.wikimedia.org/wiki/File:Cardboard_box.jpg" },
};

export interface PhotoRef { src: string; representative: boolean }

// Makine modeline göre fotoğraf. ECAS-32T artık üretilmediğinden resmi fotoğrafı yok; aynı serideki ECAS-20 gösterilir.
const MACHINE_PHOTOS: [RegExp, PhotoRef][] = [
  [/hermle c 42/i, { src: "/images/machines/hermle-c42.jpg", representative: false }],
  [/hermle c 32/i, { src: "/images/machines/hermle-c32.jpg", representative: false }],
  [/ecas-20\b/i, { src: "/images/machines/star-ecas-20.png", representative: false }],
  [/ecas-32/i, { src: "/images/machines/star-ecas-20.png", representative: true }],
  [/index abc/i, { src: "/images/machines/index-abc-65.png", representative: false }],
  [/vturn/i, { src: "/images/machines/victor-vturn-np20.jpg", representative: false }],
  [/abkant|büküm|press brake|bending/i, { src: "/images/machines/press-1.jpg", representative: true }],
];
const MACHINE_FALLBACK: Record<string, string> = {
  CNC: "/images/machines/hermle-c32.jpg", LATHE: "/images/machines/lathe-4.jpg", PRESS: "/images/machines/press-2.jpg",
};

export function machinePhoto(m: { description?: string | null; category: string }): PhotoRef | null {
  const text = m.description ?? "";
  for (const [re, ref] of MACHINE_PHOTOS) if (re.test(text)) return ref;
  const src = MACHINE_FALLBACK[m.category];
  return src ? { src, representative: true } : null;
}

// İş emri metnindeki parça adına göre fotoğraf. Sıra önemlidir: daha özel ifadeler önce gelir.
const PART_PHOTOS: [RegExp, string][] = [
  [/kesme vanası|shut-off valve/, "/images/parts/kesme-vanasi.jpg"],
  [/vana|valve|regulator/, "/images/parts/vana-govdesi.jpg"],
  [/sıkıştırmalı|compression/, "/images/parts/sikistirmali-rakor.jpg"],
  [/hortum|hose/, "/images/parts/hortum-ucu.png"],
  [/meme|nozul|nozzle/, "/images/parts/meme.jpg"],
  [/t bağlantı|te bağlantı|\btee\b/, "/images/parts/t-baglanti.jpg"],
  [/rakor|nipel|\bnut\b|nipple|fitting/, "/images/parts/rakor.jpg"],
  [/braket|bracket|kelepçe|clamp/, "/images/parts/braket.jpg"],
  [/shaft|şaft|\bmil\b/, "/images/parts/mil.png"],
  [/\bbox\b|kutu/, "/images/parts/kutu.jpg"],
];

export function partPhoto(text: string | null | undefined): string | null {
  const t = (text ?? "").toLocaleLowerCase("tr-TR");
  return PART_PHOTOS.find(([re]) => re.test(t))?.[1] ?? null;
}

export function creditLine(src: string): string {
  const c = IMAGE_CREDITS[src];
  if (!c) return "";
  return `Photo: ${c.author} — ${c.license}${c.source?.includes("wikimedia.org") ? " (Wikimedia Commons)" : ""}`;
}
