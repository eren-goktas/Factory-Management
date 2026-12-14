/**
 * Atölye çalışma takvimi (saf fonksiyonlar, DB'den bağımsız).
 *
 *  - Tek vardiya: 08:00–19:00, Pazartesi–Cuma.
 *  - Kısa molalar (yaklaşık 4 saatlik bloklar arasında, herkes aynı anda): 10:00–10:15 ve 16:30–16:45.
 *  - Öğle yemeği iki grupta: A 12:45–13:45, B 13:45–14:45. Gruplar mevcut çalışanlara göre eşit bölünür.
 *  - Son saat (18:00–19:00) yoğunluk düşükse periyodik bakıma ayrılır.
 * Zamanlar yerel saattir; dakika değerleri günün başından itibaren sayılır.
 */

export const MINUTE_MS = 60_000;
export const WORKDAY_START_MIN = 8 * 60;
export const WORKDAY_END_MIN = 19 * 60;
export const SHORT_BREAKS: [number, number][] = [[10 * 60, 10 * 60 + 15], [16 * 60 + 30, 16 * 60 + 45]];
export type LunchGroup = "A" | "B";
export const LUNCH_WINDOWS: Record<LunchGroup, [number, number]> = { A: [12 * 60 + 45, 13 * 60 + 45], B: [13 * 60 + 45, 14 * 60 + 45] };
export const MAINTENANCE_WINDOW_START_MIN = 18 * 60;

export type Interval = [number, number];

/** Verilen anın yerel gün başlangıcı (ms). */
export function dayStart(ms: number): number {
  const d = new Date(ms);
  d.setHours(0, 0, 0, 0);
  return d.getTime();
}

/** Gün başına gün ekler (yaz saati geçişlerinde de doğru kalır). */
export function addDays(day0: number, n: number): number {
  const d = new Date(day0);
  d.setDate(d.getDate() + n);
  return d.getTime();
}

/** Pazartesi–Cuma çalışma günü mü? */
export function isWorkday(ms: number): boolean {
  const g = new Date(ms).getDay();
  return g >= 1 && g <= 5;
}

export const atMinute = (day0: number, minute: number) => day0 + minute * MINUTE_MS;
export const workdayBounds = (day0: number): Interval => [atMinute(day0, WORKDAY_START_MIN), atMinute(day0, WORKDAY_END_MIN)];

export function formatClock(minute: number): string {
  return `${String(Math.floor(minute / 60)).padStart(2, "0")}:${String(minute % 60).padStart(2, "0")}`;
}

/**
 * Makinenin o gün durduğu (mola) aralıkları.
 * Çubuk sürücülü otomatlar kendi kendine çalışır, molada durmaz. Diğer makineler kısa molalarda durur;
 * öğle yemeğinde ise ekibin tamamı aynı gruptaysa durur, ekip iki gruba bölünmüşse çalışmaya devam eder.
 */
export function machinePauses(day0: number, opts: { unattended: boolean; crewGroups: LunchGroup[] }): Interval[] {
  if (opts.unattended) return [];
  const out: Interval[] = SHORT_BREAKS.map(([s, e]) => [atMinute(day0, s), atMinute(day0, e)]);
  const groups = new Set(opts.crewGroups);
  if (groups.size === 1) {
    const [s, e] = LUNCH_WINDOWS[opts.crewGroups[0]];
    out.push([atMinute(day0, s), atMinute(day0, e)]);
  }
  return out;
}

/** Aralıkları sıralar ve üst üste binenleri birleştirir. */
export function mergeIntervals(list: Interval[]): Interval[] {
  const sorted = list.filter(([s, e]) => e > s).sort((a, b) => a[0] - b[0]);
  const out: Interval[] = [];
  for (const [s, e] of sorted) {
    const last = out[out.length - 1];
    if (last && s <= last[1]) last[1] = Math.max(last[1], e);
    else out.push([s, e]);
  }
  return out;
}

/**
 * `start` anından itibaren, engelli aralıkları atlayarak en fazla `minutes` dakika çalışır; `limit` anını geçmez.
 * Döner: bitiş anı ve gerçekten çalışılan dakika.
 */
export function consume(start: number, minutes: number, blocked: Interval[], limit: number): { end: number; used: number } {
  let t = start;
  let left = minutes * MINUTE_MS;
  for (const [bs, be] of mergeIntervals(blocked)) {
    if (be <= t) continue;
    if (bs >= limit || left <= 0) break;
    const free = Math.min(bs, limit) - t;
    if (free > 0) {
      const step = Math.min(free, left);
      t += step;
      left -= step;
      if (left <= 0) break;
    }
    t = Math.max(t, be);
  }
  if (left > 0 && t < limit) {
    const step = Math.min(limit - t, left);
    t += step;
    left -= step;
  }
  return { end: Math.min(t, limit), used: (minutes * MINUTE_MS - left) / MINUTE_MS };
}

/** `t` bir engelli aralığın içindeyse aralığın sonuna kaydırır. */
export function skipBlocked(t: number, blocked: Interval[]): number {
  let cur = t;
  for (const [s, e] of mergeIntervals(blocked)) if (s <= cur && cur < e) cur = e;
  return cur;
}

/**
 * Yemek gruplarını mevcut çalışanlara göre böler.
 * Aynı makinedeki ekip farklı gruplara ayrılır (makine yemekte durmasın); kalanlar varsayılan gruplarını korur,
 * gruplar arasındaki fark en fazla 1 kişi olacak şekilde dengelenir.
 */
export function assignLunchGroups(people: { id: string; preferred: LunchGroup; machineId: string | null }[]): Map<string, LunchGroup> {
  const result = new Map<string, LunchGroup>();
  const fixed = new Set<string>();
  const byMachine = new Map<string, string[]>();
  for (const p of people) if (p.machineId) byMachine.set(p.machineId, [...(byMachine.get(p.machineId) ?? []), p.id]);
  for (const ids of Array.from(byMachine.values())) {
    if (ids.length < 2) continue;
    ids.forEach((id, i) => { result.set(id, i % 2 === 0 ? "A" : "B"); fixed.add(id); });
  }
  for (const p of people) if (!result.has(p.id)) result.set(p.id, p.preferred);

  const count = (g: LunchGroup) => Array.from(result.values()).filter((x) => x === g).length;
  // Fazla olan gruptan, sabit olmayan kişileri diğer gruba aktar
  for (let guard = 0; guard < people.length; guard++) {
    const a = count("A"), b = count("B");
    if (Math.abs(a - b) <= 1) break;
    const from: LunchGroup = a > b ? "A" : "B";
    const mover = [...people].reverse().find((p) => !fixed.has(p.id) && result.get(p.id) === from);
    if (!mover) break;
    result.set(mover.id, from === "A" ? "B" : "A");
    fixed.add(mover.id);
  }
  return result;
}

/** Does [start, end) lie inside one working day's shift (08:00–19:00)? Work and maintenance end by 19:00. */
export function withinShift(start: number, end: number): boolean {
  const [s, e] = workdayBounds(dayStart(start));
  return end > start && start >= s && end <= e;
}

/**
 * Places `minutes` of work starting at `from`, inside the shift: before 08:00 it starts at 08:00, after 19:00
 * or on a weekend it moves to the next working day at 08:00. The end is cut at 19:00 of that day.
 */
export function fitInShift(from: number, minutes: number): Interval {
  let day0 = dayStart(from);
  let start = Math.max(from, atMinute(day0, WORKDAY_START_MIN));
  while (!isWorkday(day0) || start >= atMinute(day0, WORKDAY_END_MIN)) {
    day0 = addDays(day0, 1);
    start = atMinute(day0, WORKDAY_START_MIN);
  }
  return [start, Math.min(start + minutes * MINUTE_MS, atMinute(day0, WORKDAY_END_MIN))];
}
