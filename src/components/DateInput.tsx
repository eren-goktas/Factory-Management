"use client";
import { useEffect, useRef, useState } from "react";

/**
 * English date and date-time pickers.
 * The browser's own date inputs follow the computer's language (for example "gg.aa.yyyy" on a Turkish PC),
 * so these use plain dropdowns with English month names and a 24-hour clock instead.
 * Values keep the same text format as the native inputs: "yyyy-MM-dd" and "yyyy-MM-ddTHH:mm" ("" when not set).
 * Give `name` to send the value with a form (FormData); a form reset clears the picker.
 */

export const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const pad = (n: number) => String(n).padStart(2, "0");
export const daysInMonth = (year: number, month: number) => new Date(Date.UTC(year, month, 0)).getUTCDate();

type Parts = { y: string; m: string; d: string; hh: string; mm: string };
const EMPTY: Parts = { y: "", m: "", d: "", hh: "", mm: "" };

/** "yyyy-MM-dd" or "yyyy-MM-ddTHH:mm" -> dropdown parts ("" for anything missing). */
export function splitValue(v: string | undefined): Parts {
  const r = /^(\d{4})-(\d{2})-(\d{2})(?:T(\d{2}):(\d{2}))?/.exec(v ?? "");
  return r ? { y: r[1], m: String(+r[2]), d: String(+r[3]), hh: r[4] ?? "", mm: r[5] ?? "" } : EMPTY;
}

/** Dropdown parts -> value text, or "" until every needed part is chosen. The day is capped to the month's length. */
export function joinValue(p: Parts, withTime: boolean): string {
  if (!p.y || !p.m || !p.d || (withTime && (!p.hh || !p.mm))) return "";
  const day = Math.min(+p.d, daysInMonth(+p.y, +p.m));
  const date = `${p.y}-${pad(+p.m)}-${pad(day)}`;
  return withTime ? `${date}T${p.hh}:${p.mm}` : date;
}

type Props = {
  value?: string; defaultValue?: string; onChange?: (value: string) => void;
  name?: string; required?: boolean; label?: string; className?: string;
};

function Picker({ withTime, value, defaultValue, onChange, name, required, label = withTime ? "Date and time" : "Date", className }: Props & { withTime: boolean }) {
  const controlled = value !== undefined;
  const [parts, setParts] = useState<Parts>(() => splitValue(controlled ? value : defaultValue));
  const box = useRef<HTMLSpanElement>(null);

  // Follow a new value from the parent, but keep a half-filled choice while the parent value is still empty
  useEffect(() => {
    if (controlled && value !== joinValue(parts, withTime) && (value || joinValue(parts, withTime))) setParts(splitValue(value));
  }, [value]); // eslint-disable-line react-hooks/exhaustive-deps

  // form.reset() clears the picker like a native input
  useEffect(() => {
    const form = box.current?.closest("form");
    if (!form) return;
    const reset = () => setParts(splitValue(defaultValue));
    form.addEventListener("reset", reset);
    return () => form.removeEventListener("reset", reset);
  }, [defaultValue]);

  const set = (k: keyof Parts, v: string) => {
    const next = { ...parts, [k]: v };
    setParts(next);
    const out = joinValue(next, withTime);
    if (out !== joinValue(parts, withTime)) onChange?.(out);
  };

  const thisYear = new Date().getFullYear();
  const years = Array.from({ length: 5 }, (_, i) => thisYear - 1 + i);
  if (parts.y && !years.includes(+parts.y)) years.unshift(+parts.y);
  const maxDay = parts.y && parts.m ? daysInMonth(+parts.y, +parts.m) : 31;
  const minutes = Array.from({ length: 12 }, (_, i) => pad(i * 5));
  if (parts.mm && !minutes.includes(parts.mm)) minutes.push(parts.mm), minutes.sort();
  const sel = "rounded border bg-white px-1 py-1";

  return (
    <span ref={box} className={`inline-flex flex-wrap items-center gap-1 ${className ?? ""}`}>
      <select aria-label={`${label}: day`} required={required} value={parts.d && +parts.d > maxDay ? String(maxDay) : parts.d} onChange={(e) => set("d", e.target.value)} className={sel}>
        <option value="">Day</option>
        {Array.from({ length: maxDay }, (_, i) => <option key={i} value={String(i + 1)}>{i + 1}</option>)}
      </select>
      <select aria-label={`${label}: month`} required={required} value={parts.m} onChange={(e) => set("m", e.target.value)} className={sel}>
        <option value="">Month</option>
        {MONTHS.map((n, i) => <option key={n} value={String(i + 1)}>{n}</option>)}
      </select>
      <select aria-label={`${label}: year`} required={required} value={parts.y} onChange={(e) => set("y", e.target.value)} className={sel}>
        <option value="">Year</option>
        {years.map((y) => <option key={y} value={String(y)}>{y}</option>)}
      </select>
      {withTime && (
        <>
          <select aria-label={`${label}: hour`} required={required} value={parts.hh} onChange={(e) => set("hh", e.target.value)} className={sel}>
            <option value="">Hour</option>
            {Array.from({ length: 24 }, (_, i) => <option key={i} value={pad(i)}>{pad(i)}</option>)}
          </select>
          <span>:</span>
          <select aria-label={`${label}: minute`} required={required} value={parts.mm} onChange={(e) => set("mm", e.target.value)} className={sel}>
            <option value="">Min</option>
            {minutes.map((m) => <option key={m} value={m}>{m}</option>)}
          </select>
        </>
      )}
      {name && <input type="hidden" name={name} value={joinValue(parts, withTime)} />}
    </span>
  );
}

/** Date picker in English: day, month name, year. Value "yyyy-MM-dd". */
export function DateInput(props: Props) {
  return <Picker withTime={false} {...props} />;
}

/** Date and time picker in English with a 24-hour clock. Value "yyyy-MM-ddTHH:mm". */
export function DateTimeInput(props: Props) {
  return <Picker withTime {...props} />;
}
