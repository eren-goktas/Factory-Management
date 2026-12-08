import { clsx, type ClassValue } from "clsx";
import { twMerge } from "tailwind-merge";

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

export const HOUR_MS = 3600_000;
/** Uygulama saat dilimi: Türkiye (UTC+3, yaz saati uygulaması yok). */
export const APP_TZ = "Europe/Istanbul";
const TZ_OFFSET = "+03:00";

export function formatDateTime(d: Date | string | null | undefined) {
  if (!d) return "-";
  return new Date(d).toLocaleString("tr-TR", {
    timeZone: APP_TZ, day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit",
  });
}

export function formatDate(d: Date | string | null | undefined) {
  if (!d) return "-";
  return new Date(d).toLocaleDateString("tr-TR", { timeZone: APP_TZ, day: "2-digit", month: "2-digit", year: "numeric" });
}

export function formatTime(d: Date | string) {
  return new Date(d).toLocaleTimeString("tr-TR", { timeZone: APP_TZ, hour: "2-digit", minute: "2-digit" });
}

export function formatDayLabel(d: Date | string) {
  return new Date(d).toLocaleDateString("tr-TR", { timeZone: APP_TZ, weekday: "short", day: "2-digit", month: "2-digit" });
}

/** Date -> "yyyy-MM-ddTHH:mm" (datetime-local input değeri, İstanbul saatiyle) */
export function toLocalInput(d: Date | string) {
  const shifted = new Date(new Date(d).getTime() + 3 * HOUR_MS);
  return shifted.toISOString().slice(0, 16);
}

/** "yyyy-MM-ddTHH:mm" (İstanbul saati) -> Date */
export function fromLocalInput(s: string) {
  return new Date(`${s}:00${TZ_OFFSET}`);
}

/** "yyyy-MM-dd" -> o günün İstanbul gece yarısı */
export function dateInputToMidnight(s: string) {
  return new Date(`${s}T00:00:00${TZ_OFFSET}`);
}

export function toDateInput(d: Date | string) {
  return toLocalInput(d).slice(0, 10);
}
