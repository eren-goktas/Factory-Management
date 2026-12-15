"use client";
import { useEffect, useState } from "react";
import Link from "next/link";
import FeasibilityCard, { type Feasibility } from "@/components/FeasibilityCard";
import { PRIORITIES, PRIORITY_LABELS } from "@/lib/roles-and-statuses";
import { dateInputToMidnight, formatDate, formatHours } from "@/lib/date-format";
import { DateInput } from "@/components/DateInput";

type Cell = { category: string; week: number; weekStart: number; capacityHours: number; demandHours: number; load: number };
type Heat = { weeks: number[]; categories: string[]; cells: Cell[] };
type Forecast = { workOrderId: string; code: string; finishAt: number | null; dueDate: number | null; verdict: Feasibility["verdict"] | null };
type PartLite = { id: string; code: string; name: string };

/** Yük rengi: < %70 yeşil, %70–100 sarı, > %100 kırmızı (talep kapasiteyi aşıyor). */
const heatClass = (load: number) =>
  load > 1 ? "bg-red-500 text-white" : load >= 0.85 ? "bg-amber-300" : load >= 0.7 ? "bg-amber-100" : load > 0 ? "bg-emerald-100" : "bg-slate-50 text-slate-400";
const VERDICT_BADGE: Record<string, string> = { FEASIBLE: "bg-emerald-100 text-emerald-800", RISKY: "bg-amber-100 text-amber-900", NOT_FEASIBLE: "bg-red-100 text-red-800" };
const VERDICT_TEXT: Record<string, string> = { FEASIBLE: "On time", RISKY: "Tight", NOT_FEASIBLE: "Late" };
const fmt = (ms: number) => new Date(ms).toLocaleString("en-GB", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });

/** Kapasite ısı haritası (4 hafta), sipariş yapılabilirlik kontrolü (UC-09) ve açık işlerin teslim tahmini. */
export default function CapacityPage() {
  const [heat, setHeat] = useState<Heat | null>(null);
  const [forecast, setForecast] = useState<Forecast[] | null>(null);
  const [parts, setParts] = useState<PartLite[]>([]);
  const [result, setResult] = useState<Feasibility | null>(null);
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    fetch("/api/capacity").then((r) => r.json()).then((d) => d.cells && setHeat(d));
    fetch("/api/feasibility/open").then((r) => r.json()).then((d) => Array.isArray(d) && setForecast(d));
    fetch("/api/parts").then((r) => r.json()).then((d) => Array.isArray(d) && setParts(d));
  }, []);

  async function check(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const fd = new FormData(e.currentTarget);
    setBusy(true); setErr(""); setResult(null);
    const r = await fetch("/api/feasibility", {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ partId: fd.get("partId"), quantity: fd.get("quantity"), priority: fd.get("priority"), dueDate: new Date(+dateInputToMidnight(String(fd.get("dueDate"))) + 19 * 3600_000).toISOString() }),
    });
    const j = await r.json();
    if (r.ok) setResult(j); else setErr(j.error);
    setBusy(false);
  }

  const late = forecast?.filter((f) => f.verdict === "NOT_FEASIBLE") ?? [];
  const risky = forecast?.filter((f) => f.verdict === "RISKY") ?? [];

  return (
    <div className="max-w-5xl space-y-5">
      <h1 className="text-2xl font-bold">Capacity & Order Check</h1>

      <section className="rounded border bg-white p-4">
        <h2 className="font-semibold">Will a new order fit? (UC-09)</h2>
        <p className="mb-2 text-xs text-slate-500">
          The real planner runs with the current load plus this order, without saving anything. Verdict rule: late or not fitting in 31 days → not feasible;
          less than 24 h of slack, missing material or a bottleneck above 95% → risky; otherwise feasible.
        </p>
        <form onSubmit={check} className="flex flex-wrap items-end gap-2 text-sm" aria-label="Order feasibility check">
          <label className="flex flex-col">Part
            <select name="partId" required className="rounded border px-2 py-1"><option value="">Select</option>{parts.map((p) => <option key={p.id} value={p.id}>{p.code} — {p.name}</option>)}</select>
          </label>
          <label className="flex flex-col">Quantity<input name="quantity" type="number" min={1} required className="w-28 rounded border px-2 py-1" /></label>
          <label className="flex flex-col">Priority
            <select name="priority" defaultValue="MEDIUM" className="rounded border px-2 py-1">{PRIORITIES.map((x) => <option key={x} value={x}>{PRIORITY_LABELS[x]}</option>)}</select>
          </label>
          <label className="flex flex-col">Due date<DateInput name="dueDate" required label="Due date" /></label>
          <button disabled={busy} className="rounded bg-blue-600 px-3 py-1.5 text-white disabled:opacity-50">{busy ? "Planning…" : "Check order"}</button>
          <Link href="/parts" className="text-xs text-blue-700 underline">Open the order on the Parts page →</Link>
        </form>
        {err && <p className="mt-2 text-sm text-red-700">{err}</p>}
        {result && <div className="mt-3"><FeasibilityCard r={result} /></div>}
      </section>

      <section className="rounded border bg-white p-4">
        <h2 className="font-semibold">Load heatmap — next 4 weeks</h2>
        <p className="mb-2 text-xs text-slate-500">Demand = remaining hours of open work orders due that week (overdue work counts in this week). Capacity = shift hours × efficiency, minus breaks and maintenance.</p>
        {!heat ? <p className="text-sm text-slate-500">Loading…</p> : (
          <table className="w-full text-center text-xs" aria-label="Load heatmap">
            <thead><tr><th className="p-1 text-left">Machine type</th>{heat.weeks.map((w, i) => <th key={w} className="p-1">{i === 0 ? "This week" : `Week of ${formatDate(new Date(w))}`}</th>)}</tr></thead>
            <tbody>
              {heat.categories.map((c) => (
                <tr key={c}>
                  <td className="p-1 text-left font-medium">{c}</td>
                  {heat.cells.filter((x) => x.category === c).map((x) => (
                    <td key={x.week} className="p-0.5">
                      <div className={`rounded p-2 ${heatClass(x.load)}`} title={`${formatHours(x.demandHours)} demand / ${formatHours(x.capacityHours)} capacity`}>
                        <div className="text-sm font-bold">{Math.round(x.load * 100)}%</div>
                        <div>{formatHours(x.demandHours)} / {formatHours(x.capacityHours)}</div>
                      </div>
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        )}
        <div className="mt-2 flex gap-2 text-xs"><span className="rounded bg-emerald-100 px-2">&lt; 70%</span><span className="rounded bg-amber-100 px-2">70–85%</span><span className="rounded bg-amber-300 px-2">85–100%</span><span className="rounded bg-red-500 px-2 text-white">&gt; 100% overloaded</span></div>
      </section>

      <section className="rounded border bg-white p-4">
        <h2 className="font-semibold">Open work orders — delivery forecast</h2>
        {!forecast ? <p className="text-sm text-slate-500">Planning…</p> : (
          <>
            <p className="mb-2 text-sm">{late.length} late · {risky.length} tight · {forecast.length - late.length - risky.length} on time or without due date</p>
            <table className="w-full text-xs">
              <thead className="text-left text-slate-500"><tr><th className="p-1">Work order</th><th>Due</th><th>Forecast finish</th><th>Forecast</th></tr></thead>
              <tbody>
                {[...late, ...risky].concat(forecast.filter((f) => f.verdict !== "NOT_FEASIBLE" && f.verdict !== "RISKY")).map((f) => (
                  <tr key={f.workOrderId} className="border-t">
                    <td className="p-1"><Link className="text-blue-700 underline" href={`/work-orders/${f.workOrderId}`}>{f.code}</Link></td>
                    <td>{f.dueDate ? fmt(f.dueDate) : "—"}</td>
                    <td>{f.finishAt ? fmt(f.finishAt) : "beyond 31 days"}</td>
                    <td>{f.verdict ? <span className={`rounded px-1.5 ${VERDICT_BADGE[f.verdict]}`}>{VERDICT_TEXT[f.verdict]}</span> : "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </>
        )}
      </section>
    </div>
  );
}
