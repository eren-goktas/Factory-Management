import { clsx, type ClassValue } from "clsx";
import { twMerge } from "tailwind-merge";

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

export const HOUR_MS = 3600_000;
/** Uygulama saat dilimi: Türkiye (UTC+3, yaz saati uygulaması yok). */
export const APP_TZ = "Europe/Istanbul";
const TZ_OFFSET = "+03:00";

/** Ondalık saat -> "9 h 15 min" (9.25 saat). Ondalık gösterim (9.3 h) okunaklı değildi. */
export function formatDuration(hours: number | null | undefined) {
  if (hours == null || !isFinite(hours)) return "-";
  const total = Math.round(hours * 60);
  const h = Math.floor(total / 60), m = total % 60;
  if (!h) return `${m} min`;
  return m ? `${h} h ${m} min` : `${h} h`;
}

/** Saat + dakika girişi -> ondalık saat (veritabanında durationHours olarak saklanır). */
export function hoursFromParts(h: number | string, m: number | string) {
  return (Number(h) || 0) + (Number(m) || 0) / 60;
}

/** Ondalık saat -> { h, m } (form alanlarını doldurmak için). */
export function partsFromHours(hours: number) {
  const total = Math.round(hours * 60);
  return { h: Math.floor(total / 60), m: total % 60 };
}

export function formatDateTime(d: Date | string | null | undefined) {
  if (!d) return "-";
  return new Date(d).toLocaleString("en-GB", {
    timeZone: APP_TZ, day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit",
  });
}

export function formatDate(d: Date | string | null | undefined) {
  if (!d) return "-";
  return new Date(d).toLocaleDateString("en-GB", { timeZone: APP_TZ, day: "2-digit", month: "2-digit", year: "numeric" });
}

export function formatTime(d: Date | string) {
  return new Date(d).toLocaleTimeString("en-GB", { timeZone: APP_TZ, hour: "2-digit", minute: "2-digit" });
}

export function formatDayLabel(d: Date | string) {
  return new Date(d).toLocaleDateString("en-GB", { timeZone: APP_TZ, weekday: "short", day: "2-digit", month: "2-digit" });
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
