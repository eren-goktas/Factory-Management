"use client";
import { formatHours } from "@/lib/date-format";
/** UC-09 sonucu: karar, gerekçeler, söz verilebilir tarih, darboğaz, hammadde ve fazla mesai senaryoları. */
export type Feasibility = {
  verdict: "FEASIBLE" | "RISKY" | "NOT_FEASIBLE"; summary: string; reasons: string[]; dueDate: number; finishAt: number | null;
  slackHours: number | null; promiseDate: number | null; bottleneck: { category: string; load: number } | null;
  material: { stockCode: string; unit: string; required: number; onHand: number; reserved: number; available: number; enough: boolean } | null;
  overtime: { label: string; finishAt: number | null; onTime: boolean }[];
  operations: { seq: number; name: string; category: string; hours: number }[];
};

const STYLE = {
  FEASIBLE: { box: "border-emerald-300 bg-emerald-50 text-emerald-900", badge: "bg-emerald-600", label: "✅ Can be done" },
  RISKY: { box: "border-amber-300 bg-amber-50 text-amber-900", badge: "bg-amber-500", label: "⚠ Risky" },
  NOT_FEASIBLE: { box: "border-red-300 bg-red-50 text-red-900", badge: "bg-red-600", label: "❌ Not feasible" },
};
const fmt = (ms: number) => new Date(ms).toLocaleString("en-GB", { weekday: "short", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });

export default function FeasibilityCard({ r }: { r: Feasibility }) {
  const s = STYLE[r.verdict];
  return (
    <div className={`space-y-1 rounded border p-3 text-xs ${s.box}`} role="status" aria-label="Feasibility result">
      <div className="flex flex-wrap items-center gap-2">
        <span className={`rounded px-2 py-0.5 font-semibold text-white ${s.badge}`}>{s.label}</span>
        <span className="font-medium">{r.summary}</span>
      </div>
      <ul className="list-disc pl-5">{r.reasons.map((x) => <li key={x}>{x}</li>)}</ul>
      <div className="flex flex-wrap gap-x-4">
        <span>Due: <b>{fmt(r.dueDate)}</b></span>
        <span>Planned finish: <b>{r.finishAt ? fmt(r.finishAt) : "—"}</b></span>
        <span>Earliest promise date: <b>{r.promiseDate ? new Date(r.promiseDate).toLocaleDateString("en-GB") : "beyond 31 days"}</b></span>
      </div>
      <div>Routing: {r.operations.map((o) => `op${o.seq} ${o.name} (${o.category}, ${formatHours(o.hours)})`).join(" → ")}</div>
      {r.material && (
        <div>Material {r.material.stockCode}: needs <b>{r.material.required} {r.material.unit}</b> · on hand {r.material.onHand} · reserved by open orders {r.material.reserved} · free <b className={r.material.enough ? "" : "text-red-700"}>{r.material.available}</b></div>
      )}
      {r.overtime.length > 0 && (
        <div>
          <b>Overtime options:</b>
          <ul className="list-disc pl-5">
            {r.overtime.map((o) => <li key={o.label}>{o.label}: {o.finishAt ? `finishes ${fmt(o.finishAt)}` : "still does not fit"} — {o.onTime ? <b className="text-emerald-700">on time</b> : <span className="text-red-700">late</span>}</li>)}
          </ul>
        </div>
      )}
    </div>
  );
}
