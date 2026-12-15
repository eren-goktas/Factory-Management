"use client";

/**
 * Duration entered as hours + minutes (e.g. 9 h 15 min) instead of decimal hours, so any minute value works.
 * `value` and `onChange` use hours (9.25 = 9 h 15 min).
 */
export default function DurationInput({ value, onChange, label, maxHours, autoFocus }: {
  value: number; onChange: (hours: number) => void; label: string; maxHours?: number; autoFocus?: boolean;
}) {
  const total = Math.max(0, Math.round(value * 60));
  const h = Math.floor(total / 60), m = total % 60;
  const set = (hh: number, mm: number) => onChange((Math.max(0, hh || 0) * 60 + Math.max(0, mm || 0)) / 60);
  return (
    <fieldset className="flex flex-col">
      <legend className="text-xs">{label}</legend>
      <div className="flex items-center gap-1">
        <input aria-label={`${label}: hours`} type="number" min={0} max={maxHours != null ? Math.floor(maxHours) : undefined} step={1} value={h} autoFocus={autoFocus}
          onChange={(e) => set(Number(e.target.value), m)} className="w-16 min-w-0 flex-1 rounded border px-2 py-1" />
        <span className="text-xs text-slate-500">h</span>
        <input aria-label={`${label}: minutes`} type="number" min={0} max={59} step={1} value={m}
          onChange={(e) => set(h, Math.min(59, Number(e.target.value)))} className="w-16 min-w-0 flex-1 rounded border px-2 py-1" />
        <span className="text-xs text-slate-500">min</span>
      </div>
    </fieldset>
  );
}
