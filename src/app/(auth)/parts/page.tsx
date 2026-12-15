"use client";
import { useEffect, useState } from "react";
import { useSession } from "next-auth/react";
import PartPhoto from "@/components/PartPhoto";
import PartForm, { emptyPart, type PartFormValue } from "@/components/PartForm";
import FeasibilityCard, { type Feasibility } from "@/components/FeasibilityCard";
import { COMPLEXITY_LABELS, PRIORITIES, PRIORITY_LABELS, WORK_ORDER_STATUS_LABELS, type Complexity, type WorkOrderStatus } from "@/lib/roles-and-statuses";
import { dateInputToMidnight, formatDate } from "@/lib/date-format";
import { DateInput } from "@/components/DateInput";

type Op = { id: string; seq: number; name: string; machineCategory: string; cycleSeconds: number; setupMinutes: number };
type OpenWO = { id: string; code: string; orderNo: string | null; quantity: number | null; producedQty: number; scrapQty: number; status: string; dueDate: string | null; operationSeq: number | null };
type Stock = { id: string; code: string; material: string; barDiameter: number | null; unit: string; quantity: number; minQuantity: number; parts: { code: string }[] };
type Part = {
  id: string; code: string; name: string; material: string; barDiameter: number | null; complexity: string; materialPerPiece: number; stockId: string | null;
  stock: Stock | null; operations: Op[]; workOrders: OpenWO[];
};

const COMPLEXITY_STYLE: Record<string, string> = { SIMPLE: "bg-green-100 text-green-800", MEDIUM: "bg-amber-100 text-amber-900", COMPLEX: "bg-indigo-100 text-indigo-900" };
const fmtSec = (s: number) => (s >= 60 ? `${Math.floor(s / 60)} min ${s % 60 ? `${s % 60} s` : ""}` : `${s} s`);
const toForm = (p: Part): PartFormValue => ({
  id: p.id, code: p.code, name: p.name, material: p.material, barDiameter: p.barDiameter?.toString() ?? "", complexity: p.complexity,
  materialPerPiece: String(p.materialPerPiece), stockId: p.stockId ?? "",
  operations: p.operations.map((o) => ({ name: o.name, machineCategory: o.machineCategory, cycleSeconds: String(o.cycleSeconds), setupMinutes: String(o.setupMinutes) })),
});
/** Teslim günü vardiya sonu (19:00). */
const dueAt = (s: string) => new Date(+dateInputToMidnight(s) + 19 * 3600_000).toISOString();

/** Parça kartları, rota düzenleme, hammadde stoğu ve sipariş öncesi yapılabilirlik kontrolü. */
export default function PartsPage() {
  const { data } = useSession();
  const canEdit = data?.user?.role === "PLANNER" || data?.user?.role === "ADMIN";
  const [parts, setParts] = useState<Part[]>([]);
  const [stocks, setStocks] = useState<Stock[]>([]);
  const [msg, setMsg] = useState("");
  const [editing, setEditing] = useState<PartFormValue | null>(null);
  const [checks, setChecks] = useState<Record<string, Feasibility | string>>({});
  const [busy, setBusy] = useState<string | null>(null);
  const load = () => {
    fetch("/api/parts").then((r) => r.json()).then((d) => Array.isArray(d) && setParts(d));
    fetch("/api/materials").then((r) => r.json()).then((d) => Array.isArray(d) && setStocks(d));
  };
  useEffect(() => { load(); }, []);

  const formBody = (form: HTMLFormElement) => {
    const fd = new FormData(form);
    return { quantity: fd.get("quantity"), priority: fd.get("priority"), dueDate: fd.get("dueDate") ? dueAt(String(fd.get("dueDate"))) : "" };
  };

  async function check(p: Part, form: HTMLFormElement) {
    if (!form.reportValidity()) return;
    setBusy(p.id);
    const r = await fetch("/api/feasibility", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ partId: p.id, ...formBody(form) }) });
    const j = await r.json();
    setChecks({ ...checks, [p.id]: r.ok ? j : j.error });
    setBusy(null);
  }

  async function order(p: Part, e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget;
    const r = await fetch(`/api/parts/${p.id}/orders`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(formBody(form)) });
    const j = await r.json();
    setMsg(r.ok ? `${j.orderNo} opened: ${j.workOrders.map((w: { code: string }) => w.code).join(" → ")}. Use "Auto-Plan" on a schedule to place it.` : j.error);
    if (r.ok) { form.reset(); setChecks({ ...checks, [p.id]: "" }); load(); }
  }

  async function remove(p: Part) {
    if (!confirm(`Delete part ${p.code}?`)) return;
    const r = await fetch(`/api/parts/${p.id}`, { method: "DELETE" });
    setMsg(r.ok ? `${p.code} deleted.` : (await r.json()).error);
    load();
  }

  async function saveStock(s: Stock, quantity: string) {
    const r = await fetch(`/api/materials/${s.id}`, { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ quantity }) });
    setMsg(r.ok ? `${s.code} stock updated to ${quantity} ${s.unit}.` : (await r.json()).error);
    load();
  }

  async function addStock(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget;
    const r = await fetch("/api/materials", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(Object.fromEntries(new FormData(form))) });
    const j = await r.json();
    setMsg(r.ok ? `${j.code} added to stock.` : j.error);
    if (r.ok) { form.reset(); load(); }
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-3">
        <h1 className="text-2xl font-bold">Parts & Routings</h1>
        {canEdit && !editing && <button onClick={() => setEditing(emptyPart())} className="rounded bg-blue-600 px-3 py-1.5 text-sm text-white">+ Add Part</button>}
      </div>
      <p className="text-sm text-slate-600">
        Each part has an operation sequence; the next operation cannot start before the previous one ends. A setter does the setup.
        Harder parts have longer cycle and setup times. The planner computes time as: setup + quantity × cycle ÷ machine efficiency.
        Use <b>Check</b> before opening an order to see whether it fits the current load.
      </p>
      {editing && <PartForm key={editing.id ?? "new"} initial={editing} stocks={stocks} onCancel={() => setEditing(null)} onSaved={(m) => { setMsg(m); setEditing(null); load(); }} />}
      {msg && <p className="rounded bg-slate-100 p-2 text-sm" role="status">{msg}</p>}
      <div className="grid gap-3 lg:grid-cols-2">
        {parts.map((p) => {
          const orders = Array.from(new Set(p.workOrders.map((w) => w.orderNo ?? w.code)));
          const c = checks[p.id];
          return (
            <div key={p.id} className="flex gap-3 rounded border bg-white p-3 text-sm">
              <PartPhoto text={p.name} className="h-24 w-24 shrink-0" />
              <div className="min-w-0 flex-1 space-y-2">
                <div className="flex flex-wrap items-center gap-2">
                  <b>{p.code}</b> {p.name}
                  <span className={`rounded px-1.5 text-xs ${COMPLEXITY_STYLE[p.complexity]}`}>{COMPLEXITY_LABELS[p.complexity as Complexity] ?? p.complexity}</span>
                  {canEdit && (
                    <span className="ml-auto flex gap-2 text-xs">
                      <button onClick={() => setEditing(toForm(p))} className="text-blue-700 underline">Edit</button>
                      <button onClick={() => remove(p)} className="text-red-600 underline">Delete</button>
                    </span>
                  )}
                </div>
                <p className="text-xs text-slate-500">
                  {p.material}{p.barDiameter && ` · bar Ø${p.barDiameter} mm`}
                  {p.stock && ` · stock ${p.stock.code}, ${p.materialPerPiece} ${p.stock.unit}/pc`}
                </p>
                <table className="w-full text-xs">
                  <thead><tr className="text-left text-slate-500"><th>Op</th><th>Operation</th><th>Machine</th><th>Cycle</th><th>Setup</th></tr></thead>
                  <tbody>
                    {p.operations.map((o) => (
                      <tr key={o.id} className="border-t"><td>{o.seq}</td><td>{o.name}</td><td>{o.machineCategory}</td><td>{fmtSec(o.cycleSeconds)}</td><td>{o.setupMinutes} min</td></tr>
                    ))}
                  </tbody>
                </table>
                {orders.length > 0 && (
                  <div className="text-xs">
                    <b>Open orders:</b>
                    {orders.map((no) => {
                      const ops = p.workOrders.filter((w) => (w.orderNo ?? w.code) === no).sort((a, b) => (a.operationSeq ?? 0) - (b.operationSeq ?? 0));
                      return (
                        <div key={no} className="mt-1 flex flex-wrap items-center gap-2">
                          <span className="font-medium">{no}</span>
                          {ops.map((w) => {
                            const good = w.producedQty - w.scrapQty;
                            return (
                              <span key={w.id} className="rounded bg-slate-100 px-1" title={WORK_ORDER_STATUS_LABELS[w.status as WorkOrderStatus]}>
                                op{w.operationSeq}: {good}/{w.quantity}{w.scrapQty > 0 && <span className="text-red-600"> (scrap {w.scrapQty})</span>}
                              </span>
                            );
                          })}
                          {ops[0]?.dueDate && <span className="text-slate-500">due {formatDate(ops[0].dueDate)}</span>}
                        </div>
                      );
                    })}
                  </div>
                )}
                {canEdit && (
                  <form onSubmit={(e) => order(p, e)} className="flex flex-wrap items-end gap-2 text-xs" aria-label={`Order ${p.code}`}>
                    <label className="flex flex-col">Quantity<input name="quantity" type="number" min={1} required className="w-24 rounded border px-1" /></label>
                    <label className="flex flex-col">Priority
                      <select name="priority" defaultValue="MEDIUM" className="rounded border px-1">{PRIORITIES.map((x) => <option key={x} value={x}>{PRIORITY_LABELS[x]}</option>)}</select>
                    </label>
                    <label className="flex flex-col">Due<DateInput name="dueDate" required label="Due" /></label>
                    <button type="button" disabled={busy === p.id} onClick={(e) => check(p, e.currentTarget.form!)} className="rounded border border-blue-600 px-2 py-1 text-blue-700 disabled:opacity-50">
                      {busy === p.id ? "Checking…" : "Check"}
                    </button>
                    <button className="rounded bg-blue-600 px-2 py-1 text-white">Open order</button>
                  </form>
                )}
                {c && (typeof c === "string" ? <p className="text-xs text-red-700">{c}</p> : <FeasibilityCard r={c} />)}
              </div>
            </div>
          );
        })}
      </div>

      <section className="rounded border bg-white p-3 text-sm">
        <h2 className="mb-2 font-semibold">Raw material stock</h2>
        <table className="w-full text-xs">
          <thead><tr className="text-left text-slate-500"><th className="p-1">Code</th><th>Material</th><th>Unit</th><th>On hand</th><th>Minimum</th><th>Used by</th></tr></thead>
          <tbody>
            {stocks.map((s) => (
              <tr key={s.id} className="border-t">
                <td className="p-1 font-medium">{s.code}</td>
                <td>{s.material}{s.barDiameter ? ` Ø${s.barDiameter}` : ""}</td>
                <td>{s.unit}</td>
                <td>
                  {canEdit
                    ? <input aria-label={`${s.code} quantity`} type="number" min={0} step="0.1" defaultValue={s.quantity} onBlur={(e) => +e.target.value !== s.quantity && saveStock(s, e.target.value)} className={`w-24 rounded border px-1 ${s.quantity < s.minQuantity ? "border-red-400 text-red-700" : ""}`} />
                    : s.quantity}
                </td>
                <td>{s.minQuantity}</td>
                <td>{s.parts.map((x) => x.code).join(", ") || "—"}</td>
              </tr>
            ))}
          </tbody>
        </table>
        {canEdit && (
          <form onSubmit={addStock} className="mt-2 flex flex-wrap items-end gap-2 text-xs" aria-label="Add stock item">
            <label className="flex flex-col">Code<input name="code" required placeholder="BAR-CUZN-30" className="w-32 rounded border px-1" /></label>
            <label className="flex flex-col">Material<input name="material" required placeholder="CuZn39Pb3 brass bar" className="w-44 rounded border px-1" /></label>
            <label className="flex flex-col">Bar Ø<input name="barDiameter" type="number" step="0.5" className="w-16 rounded border px-1" /></label>
            <label className="flex flex-col">Unit<select name="unit" className="rounded border px-1"><option>m</option><option>kg</option><option>sheet</option><option>pcs</option></select></label>
            <label className="flex flex-col">Quantity<input name="quantity" type="number" min={0} step="0.1" required className="w-20 rounded border px-1" /></label>
            <label className="flex flex-col">Minimum<input name="minQuantity" type="number" min={0} step="0.1" defaultValue={0} className="w-20 rounded border px-1" /></label>
            <button className="rounded bg-blue-600 px-2 py-1 text-white">Add stock</button>
          </form>
        )}
      </section>
    </div>
  );
}
