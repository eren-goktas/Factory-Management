"use client";
import { useEffect, useState } from "react";
import { MACHINE_CATEGORIES, PRIORITY_LABELS, WORK_ORDER_STATUS_LABELS, WORK_ORDER_TYPE_LABELS, type Priority, type WorkOrderStatus } from "@/lib/roles-and-statuses";
import { IMPORT_COLUMNS, type ImportRowError } from "@/lib/work-orders";
import { formatDate, formatDuration, hoursFromParts } from "@/lib/date-format";
import ExportButtons from "@/components/ExportButtons";
import PartPhoto from "@/components/PartPhoto";
import TaskProgressBar from "@/components/TaskProgressBar";

type WO = {
  id: string; code: string; description: string; durationHours: number; status: string; priority: string; type: string;
  quantity: number | null; dueDate: string | null; machineCategory: string | null; machine: { name: string } | null;
  steps?: { isDone: boolean; durationMinutes: number }[];
};
type ImportState = { msg: string; errors: ImportRowError[]; warnings: ImportRowError[] };
const empty = { code: "", description: "", durationH: "2", durationM: "0", quantity: "", dueDate: "", priority: "MEDIUM", machineCategory: "" };
const NO_IMPORT: ImportState = { msg: "", errors: [], warnings: [] };

/** zod flatten() çıktısını okunur tek satıra çevirir. */
function errorText(j: { error?: string; issues?: { fieldErrors?: Record<string, string[]> } }) {
  const fields = Object.entries(j.issues?.fieldErrors ?? {}).map(([k, v]) => `${k}: ${v.join(", ")}`);
  return (fields.length ? fields : [j.error]).filter(Boolean).join(" · ") || "An error occurred";
}

export default function WorkOrdersPage() {
  const [items, setItems] = useState<WO[]>([]);
  const [f, setF] = useState(empty);
  const [msg, setMsg] = useState("");
  const [typeFilter, setTypeFilter] = useState("PRODUCTION");
  const [csv, setCsv] = useState<{ name: string; text: string } | null>(null);
  const [imp, setImp] = useState<ImportState>(NO_IMPORT);
  const [forecast, setForecast] = useState<Record<string, { verdict: string | null; finishAt: number | null }>>({});
  const load = () => {
    fetch("/api/work-orders").then((r) => r.json()).then((d) => Array.isArray(d) && setItems(d));
    // Yoğunluğa göre teslim tahmini (UC-09): yalnızca planlamacı/müdür/admin görür
    fetch("/api/feasibility/open").then((r) => (r.ok ? r.json() : [])).then((d) => Array.isArray(d) && setForecast(Object.fromEntries(d.map((x: { workOrderId: string; verdict: string | null; finishAt: number | null }) => [x.workOrderId, x]))));
  };
  useEffect(() => { load(); }, []);

  async function create(e: React.FormEvent) {
    e.preventDefault();
    const { durationH, durationM, ...rest } = f;
    const durationHours = hoursFromParts(durationH, durationM);
    if (durationHours <= 0) { setMsg("Duration must be greater than zero"); return; }
    const r = await fetch("/api/work-orders", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ ...rest, durationHours }) });
    if (r.ok) { setF(empty); setMsg("Work order created and added to the planning queue."); } else setMsg(errorText(await r.json()));
    load();
  }
  async function remove(id: string) {
    if (!confirm("Delete this work order?")) return;
    await fetch(`/api/work-orders/${id}`, { method: "DELETE" }); load();
  }
  async function runImport(dryRun: boolean) {
    if (!csv) return;
    const r = await fetch("/api/work-orders/import", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ csv: csv.text, dryRun }) });
    const j = await r.json();
    const msg = !r.ok ? j.error : dryRun ? `${j.count} rows valid. Ready to import.` : `${j.count} work orders imported.`;
    setImp({ msg, errors: j.errors ?? [], warnings: j.warnings ?? [] });
    if (!r.ok) return;
    if (!dryRun) { setCsv(null); load(); }
  }

  const shown = items.filter((w) => !typeFilter || w.type === typeFilter);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-3"><h1 className="text-2xl font-bold">Work Orders</h1><ExportButtons csvHref="/api/export/work-orders" /></div>
      <form onSubmit={create} className="grid grid-cols-2 gap-2 rounded border bg-white p-3 text-sm md:grid-cols-4">
        <label className="flex flex-col">Code<input required placeholder="e.g. WO-1009" value={f.code} onChange={(e) => setF({ ...f, code: e.target.value })} className="rounded border px-2 py-1" /></label>
        <label className="col-span-1 flex flex-col md:col-span-3">Product / description<input required placeholder="e.g. Shaft A" value={f.description} onChange={(e) => setF({ ...f, description: e.target.value })} className="rounded border px-2 py-1" /></label>
        <div className="flex flex-col">Duration
          <div className="flex items-center gap-1">
            <input type="number" min={0} max={744} step={1} required aria-label="Hours" value={f.durationH} onChange={(e) => setF({ ...f, durationH: e.target.value })} className="w-16 min-w-0 flex-1 rounded border px-2 py-1" /> h
            <input type="number" min={0} max={59} step={1} aria-label="Minutes" value={f.durationM} onChange={(e) => setF({ ...f, durationM: e.target.value })} className="w-16 min-w-0 flex-1 rounded border px-2 py-1" /> min
          </div>
        </div>
        <label className="flex flex-col">Quantity<input type="number" min={1} step={1} value={f.quantity} onChange={(e) => setF({ ...f, quantity: e.target.value })} className="rounded border px-2 py-1" /></label>
        <label className="flex flex-col">Due date<input type="date" value={f.dueDate} onChange={(e) => setF({ ...f, dueDate: e.target.value })} className="rounded border px-2 py-1" /></label>
        <label className="flex flex-col">Priority
          <select value={f.priority} onChange={(e) => setF({ ...f, priority: e.target.value })} className="rounded border px-2 py-1">
            {Object.entries(PRIORITY_LABELS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </select>
        </label>
        <label className="flex flex-col">Required machine type
          <select value={f.machineCategory} onChange={(e) => setF({ ...f, machineCategory: e.target.value })} className="rounded border px-2 py-1">
            <option value="">Any</option>
            {MACHINE_CATEGORIES.map((c) => <option key={c} value={c}>{c}</option>)}
          </select>
        </label>
        <div className="flex items-end"><button className="rounded bg-blue-600 px-3 py-1.5 text-white">Create</button></div>
        {msg && <span className="col-span-2 text-slate-600 md:col-span-4">{msg}</span>}
      </form>

      <section className="rounded border bg-white p-3 text-sm">
        <h2 className="font-semibold">Import from CSV</h2>
        <p className="text-xs text-slate-500">
          Save the “WorkOrders” sheet in Excel as CSV. Required columns: {IMPORT_COLUMNS.join(", ")}. If any row has an error, nothing is added.
        </p>
        <div className="mt-2 flex flex-wrap items-center gap-2">
          <input type="file" accept=".csv,text/csv" onChange={async (e) => {
            const file = e.target.files?.[0];
            setImp(NO_IMPORT);
            setCsv(file ? { name: file.name, text: await file.text() } : null);
          }} />
          <button type="button" disabled={!csv} onClick={() => runImport(true)} className="rounded border px-3 py-1 disabled:opacity-40">Validate</button>
          <button type="button" disabled={!csv} onClick={() => runImport(false)} className="rounded bg-blue-600 px-3 py-1 text-white disabled:opacity-40">Import</button>
          {imp.msg && <span className={imp.errors.length ? "text-red-700" : "text-green-700"}>{imp.msg}</span>}
        </div>
        {imp.errors.length > 0 && (
          <ul className="mt-2 max-h-40 list-disc overflow-auto pl-5 text-xs text-red-700">
            {imp.errors.map((e, i) => <li key={i}>{e.row ? `Row ${e.row}` : "File"}{e.field ? ` (${e.field})` : ""}: {e.message}</li>)}
          </ul>
        )}
        {imp.warnings.length > 0 && (
          <ul className="mt-2 max-h-40 list-disc overflow-auto pl-5 text-xs text-amber-700">
            {imp.warnings.map((e, i) => <li key={i}>Warning · Row {e.row}{e.field ? ` (${e.field})` : ""}: {e.message}</li>)}
          </ul>
        )}
      </section>

      <div className="flex items-center gap-2 text-sm">
        Type:
        {[...Object.entries(WORK_ORDER_TYPE_LABELS), ["", "All"]].map(([k, v]) => (
          <button key={k} onClick={() => setTypeFilter(k)} className={`rounded px-2 py-0.5 ${typeFilter === k ? "bg-slate-800 text-white" : "border bg-white"}`}>{v}</button>
        ))}
        <span className="text-slate-500">({shown.length})</span>
      </div>
      <table className="w-full rounded border bg-white text-sm">
        <thead className="bg-slate-100 text-left"><tr>
          <th className="p-2">Code</th><th className="p-2">Description</th><th className="p-2">Type</th><th className="p-2">Duration</th><th className="p-2">Qty</th>
          <th className="p-2">Due</th><th className="p-2">Priority</th><th className="p-2">Machine type</th><th className="p-2">Status</th><th className="p-2" title="Delivery forecast with the current load">Forecast</th><th className="p-2">Machine</th><th className="p-2"></th>
        </tr></thead>
        <tbody>{shown.map((w) => (
          <tr key={w.id} className="border-t">
            <td className="p-2 font-medium"><a className="text-blue-700 hover:underline" href={`/work-orders/${w.id}`}>{w.code}</a></td>
            <td className="p-2">
              <div className="flex items-center gap-2">
                <PartPhoto text={w.description} className="h-10 w-10 shrink-0" />
                <span>{w.description}</span>
              </div>
            </td>
            <td className="p-2">{WORK_ORDER_TYPE_LABELS[w.type] ?? w.type}</td>
            <td className="p-2">{formatDuration(w.durationHours)}</td>
            <td className="p-2">{w.quantity ?? "—"}</td>
            <td className="p-2">{formatDate(w.dueDate)}</td>
            <td className="p-2">{PRIORITY_LABELS[w.priority as Priority] ?? w.priority}</td>
            <td className="p-2">{w.machineCategory ?? "—"}</td>
            <td className="p-2">
              {WORK_ORDER_STATUS_LABELS[w.status as WorkOrderStatus] ?? w.status}
              {w.type !== "PRODUCTION" && w.steps && w.steps.length > 0 && <TaskProgressBar steps={w.steps} className="mt-1" />}
            </td>
            <td className="p-2">{(() => {
              const fc = forecast[w.id];
              if (!fc?.verdict) return "—";
              const cls = fc.verdict === "FEASIBLE" ? "bg-emerald-100 text-emerald-800" : fc.verdict === "RISKY" ? "bg-amber-100 text-amber-900" : "bg-red-100 text-red-800";
              const label = fc.verdict === "FEASIBLE" ? "On time" : fc.verdict === "RISKY" ? "Tight" : "Late";
              return <span className={`rounded px-1.5 text-xs ${cls}`} title={fc.finishAt ? `Forecast finish ${new Date(fc.finishAt).toLocaleString("en-GB")}` : "Does not fit in 31 days"}>{label}</span>;
            })()}</td>
            <td className="p-2">{w.machine?.name ?? "—"}</td>
            <td className="p-2"><button onClick={() => remove(w.id)} className="text-red-600">Delete</button></td>
          </tr>
        ))}</tbody>
      </table>
    </div>
  );
}
