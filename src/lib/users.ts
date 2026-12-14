/** FR-10: kullanıcı girdisi doğrulaması. POST tam şemayı, PUT `.partial()` sürümünü kullanır. */
import { z } from "zod";
import { MACHINE_CATEGORIES, POSITIONS, ROLES } from "@/lib/roles-and-statuses";

export const userInput = z.object({
  name: z.string().trim().min(1, "Name is required").max(100),
  // Giriş e-postayı küçük harfle arar; kayıt da aynı biçimde tutulur
  email: z.string().trim().toLowerCase().email("Invalid email"),
  password: z.string().min(8, "Password must be at least 8 characters"),
  role: z.enum(ROLES, "Invalid role"),
  // Atölye mevkisi; ofis personelinde boş. Varsayılan verilmez: kısmi güncellemede mevcut değer korunur.
  position: z.union([z.enum(POSITIONS, "Invalid position"), z.literal("")]).optional(),
  lunchGroup: z.enum(["A", "B"], "Invalid lunch group").optional(),
  skills: z.string().trim().max(200).optional()
    .transform((s) => s?.split(",").map((x) => x.trim().toUpperCase()).filter(Boolean).join(","))
    .refine((s) => !s || s.split(",").every((x) => /^[A-Z]+$/.test(x)), "Skills must be comma-separated words"),
});
/** Makine tipleri aynı zamanda beceri adıdır: LATHE becerisi olan LATHE makinesinde çalışabilir. */
export const SKILL_HINT = MACHINE_CATEGORIES.join(", ");

/** Atölye çalışanı ekleme (UC-10): rol her zaman WORKER, mevki zorunlu. */
export const staffInput = z.object({
  name: z.string().trim().min(1, "Name is required").max(100),
  email: z.string().trim().toLowerCase().email("Invalid email"),
  password: z.string().min(8, "Password must be at least 8 characters"),
  position: z.enum(POSITIONS, "Select a position"),
  lunchGroup: z.enum(["A", "B"], "Invalid lunch group").default("A"),
  skills: userInput.shape.skills,
});
