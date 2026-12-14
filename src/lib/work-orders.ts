/**
 * İş emri doğrulama (FR-01) ve CSV içe aktarma ayrıştırıcısı (FR-02). DB'den bağımsızdır; birim testleri tests/ altında.
 */
import { z } from "zod";
import { MACHINE_CATEGORIES, PRIORITIES } from "@/lib/roles-and-statuses";

/** Yalnızca tarih verilen teslim tarihleri ("2026-11-03") o günün sonu olarak yorumlanır. */
const dateLike = z.union([z.string(), z.date()]).transform((v, ctx) => {
  const dateOnly = typeof v === "string" ? /^(\d{4})-(\d{2})-(\d{2})$/.exec(v.trim()) : null;
  const d = dateOnly ? new Date(+dateOnly[1], +dateOnly[2] - 1, +dateOnly[3], 23, 59, 59) : new Date(v);
  if (isNaN(+d)) { ctx.addIssue({ code: "custom", message: "Invalid date" }); return z.NEVER; }
  return d;
});

export const workOrderInput = z.object({
  code: z.string().trim().min(1, "Code is required").max(40),
  description: z.string().trim().min(1, "Description is required").max(500),
  durationHours: z.coerce.number().positive("Duration must be greater than zero").max(24 * 31, "Duration exceeds the planning horizon"),
  quantity: z.coerce.number().int().positive("Quantity must be greater than zero").optional(),
  dueDate: dateLike.optional(),
  // Varsayılan burada verilmez: partial() güncellemelerinde mevcut değeri ezmesin
  priority: z.enum(PRIORITIES).optional(),
  machineCategory: z.enum(MACHINE_CATEGORIES).optional(),
});
export type WorkOrderInput = z.infer<typeof workOrderInput>;

/** Boş string alanlarını "girilmedi" (undefined) olarak ele alır. */
export function emptyToUndefined<T extends Record<string, unknown>>(o: T): T {
  return Object.fromEntries(Object.entries(o).map(([k, v]) => [k, v === "" || v === null ? undefined : v])) as T;
}

const PRIORITY_ALIASES: Record<string, (typeof PRIORITIES)[number]> = {
  LOW: "LOW", DUSUK: "LOW", "DÜŞÜK": "LOW",
  NORMAL: "MEDIUM", MEDIUM: "MEDIUM", ORTA: "MEDIUM",
  HIGH: "HIGH", YUKSEK: "HIGH", "YÜKSEK": "HIGH",
  URGENT: "URGENT", ACIL: "URGENT", "ACİL": "URGENT",
};

const MACHINE_ALIASES: Record<string, (typeof MACHINE_CATEGORIES)[number]> = {
  CNC: "CNC", PRESS: "PRESS", PRES: "PRESS", LATHE: "LATHE", TORNA: "LATHE", TURNING: "LATHE",
  WELDING: "WELDING", KAYNAK: "WELDING", GRINDING: "GRINDING", TASLAMA: "GRINDING",
};

/** Excel "WorkOrders" sayfasının sütunları (Factory_Scheduling_Example_Data.xlsx, OD-01). */
export const IMPORT_COLUMNS = ["WorkOrderID", "ProductType", "Quantity", "EstimatedMinutes", "Priority", "DueDate", "RequiredMachineType"] as const;

export interface ImportRowError { row: number; field?: string; message: string }
export interface ImportResult { rows: WorkOrderInput[]; errors: ImportRowError[]; warnings: ImportRowError[] }

/** Tırnaklı alanları destekleyen basit CSV satır ayrıştırıcı. */
function splitCsvLine(line: string, delimiter: string): string[] {
  const out: string[] = [];
  let cur = "", quoted = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (quoted) {
      if (ch === '"' && line[i + 1] === '"') { cur += '"'; i++; }
      else if (ch === '"') quoted = false;
      else cur += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === delimiter) { out.push(cur); cur = ""; }
    else cur += ch;
  }
  out.push(cur);
  return out.map((s) => s.trim());
}

// Yerelden bağımsız büyük harf: tr-TR "High" → "HİGH" yapıp İngilizce değerleri bozar. "Acil" → "ACIL" (alias'ta var).
const norm = (s: string) => s.trim().toUpperCase();

/**
 * CSV metnini iş emirlerine çevirir. Ayırıcı "," veya ";" olabilir (Türkçe Excel ";" kullanır).
 * Her satır doğrulanır; hatalar satır numarasıyla döner. Dosya içinde tekrar eden kodlar da hata sayılır.
 */
export function parseWorkOrderCsv(text: string): ImportResult {
  const lines = text.replace(/^﻿/, "").split(/\r?\n/).filter((l) => l.trim() !== "");
  if (!lines.length) return { rows: [], errors: [{ row: 0, message: "File is empty" }], warnings: [] };
  const delimiter = (lines[0].match(/;/g)?.length ?? 0) > (lines[0].match(/,/g)?.length ?? 0) ? ";" : ",";
  const header = splitCsvLine(lines[0], delimiter).map((h) => h.toLowerCase());
  const missing = IMPORT_COLUMNS.filter((c) => !header.includes(c.toLowerCase()));
  if (missing.length) return { rows: [], errors: [{ row: 1, message: `Missing column(s): ${missing.join(", ")}` }], warnings: [] };
  const col = (cells: string[], name: string) => cells[header.indexOf(name.toLowerCase())] ?? "";

  const rows: WorkOrderInput[] = [];
  const errors: ImportRowError[] = [];
  const warnings: ImportRowError[] = [];
  const seen = new Set<string>();
  lines.slice(1).forEach((line, i) => {
    const rowNo = i + 2; // başlık 1. satır
    const cells = splitCsvLine(line, delimiter);
    const prio = norm(col(cells, "Priority"));
    const type = norm(col(cells, "RequiredMachineType"));
    const minutes = Number(col(cells, "EstimatedMinutes").replace(",", "."));
    const rowErrors: ImportRowError[] = [];
    if (prio && !PRIORITY_ALIASES[prio]) rowErrors.push({ row: rowNo, field: "Priority", message: `Unknown priority: ${col(cells, "Priority")}` });
    // Hattımızda karşılığı olmayan tip (ör. Packaging) kaydı engellemez; iş tipsiz eklenir, planlamacı makineyi seçer
    if (type && !MACHINE_ALIASES[type]) warnings.push({ row: rowNo, field: "RequiredMachineType", message: `Unknown machine type "${col(cells, "RequiredMachineType")}": will be added without a type constraint` });

    const parsed = workOrderInput.safeParse(emptyToUndefined({
      code: col(cells, "WorkOrderID"),
      description: col(cells, "ProductType"),
      durationHours: isFinite(minutes) && minutes > 0 ? Math.round((minutes / 60) * 100) / 100 : minutes,
      quantity: col(cells, "Quantity"),
      dueDate: col(cells, "DueDate"),
      priority: PRIORITY_ALIASES[prio] ?? (prio ? "MEDIUM" : ""),
      machineCategory: MACHINE_ALIASES[type] ?? "",
    }));
    if (!parsed.success) {
      for (const issue of parsed.error.issues) {
        const field = String(issue.path[0] ?? "");
        rowErrors.push({ row: rowNo, field, message: field === "durationHours" ? "EstimatedMinutes must be a positive number" : issue.message });
      }
    } else if (seen.has(parsed.data.code)) {
      rowErrors.push({ row: rowNo, field: "WorkOrderID", message: `Dosyada tekrar eden kod: ${parsed.data.code}` });
    }
    if (rowErrors.length) errors.push(...rowErrors);
    else if (parsed.success) { rows.push(parsed.data); seen.add(parsed.data.code); }
  });
  return { rows, errors, warnings: warnings.filter((w) => !errors.some((e) => e.row === w.row)) };
}
