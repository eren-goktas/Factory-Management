"use client";
import { useState } from "react";
import { COMPLEXITIES, COMPLEXITY_LABELS, MACHINE_CATEGORIES } from "@/lib/roles-and-statuses";
import { COMPLEXITY_DEFAULTS } from "@/lib/parts";

export type PartFormValue = {
  id?: string; code: string; name: string; material: string; barDiameter: string; complexity: string; materialPerPiece: string; stockId: string;
  operations: { name: string; machineCategory: string; cycleSeconds: string; setupMinutes: string }[];
};
export const emptyPart = (): PartFormValue => ({
  code: "", name: "", material: "", barDiameter: "", complexity: "SIMPLE", materialPerPiece: "0", stockId: "",
  operations: [{ name: "", machineCategory: "LATHE", cycleSeconds: "30", setupMinutes: "30" }],
});

/** Parça kartı + rota düzenleyici. Operasyonlar sırayla 10, 20, 30… numaralanır; yukarı/aşağı taşınabilir. */
export default function PartForm({ initial, stocks, onSaved, onCancel }: {
  initial: PartFormValue; stocks: { id: string; code: string; unit: string }[]; onSaved: (msg: string) => void; onCancel: () => void;
}) {
  const [f, setF] = useState(initial);
  const [err, setErr] = useState("");
  const op = (i: number, k: keyof PartFormValue["operations"][number], v: string) =>
    setF({ ...f, operations: f.operations.map((o, j) => (j === i ? { ...o, [k]: v } : o)) });
  const move = (i: number, d: -1 | 1) => {
    const ops = [...f.operations]; const j = i + d;
    if (j < 0 || j >= ops.length) return;
    [ops[i], ops[j]] = [ops[j], ops[i]]; setF({ ...f, operations: ops });
  };
  // Zorluk değişince boş/öntanımlı süreler önerilen değerlerle doldurulur
  const setComplexity = (c: string) => {
    const d = COMPLEXITY_DEFAULTS[c as keyof typeof COMPLEXITY_DEFAULTS];
    setF({ ...f, complexity: c, operations: f.operations.map((o) => ({ ...o, cycleSeconds: String(d.cycleSeconds), setupMinutes: String(d.setupMinutes) })) });
  };
  const unit = stocks.find((s) => s.id === f.stockId)?.unit ?? "unit";

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    const r = await fetch(f.id ? `/api/parts/${f.id}` : "/api/parts", { method: f.id ? "PUT" : "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(f) });
    const j = await r.json();
    if (!r.ok) { setErr(j.error); return; }
    onSaved(`${j.code} ${f.id ? "updated" : "added"} with ${j.operations.length} operation(s).`);
  }

  const input = "rounded border px-2 py-1";
  return (
    <form onSubmit={submit} className="space-y-2 rounded border border-blue-200 bg-blue-50/40 p-3 text-sm" aria-label={f.id ? "Edit part" : "Add part"}>
      <h2 className="font-semibold">{f.id ? `Edit ${initial.code}` : "New part"}</h2>
      <div className="grid grid-cols-2 gap-2 md:grid-cols-4">
        <label className="flex flex-col">Code<input required value={f.code} onChange={(e) => setF({ ...f, code: e.target.value })} placeholder="P-501" className={input} /></label>
        <label className="col-span-1 flex flex-col md:col-span-2">Name<input required value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} placeholder="e.g. Brass elbow 1/2&quot;" className={input} /></label>
        <label className="flex flex-col">Complexity
          <select value={f.complexity} onChange={(e) => setComplexity(e.target.value)} className={input}>{COMPLEXITIES.map((c) => <option key={c} value={c}>{COMPLEXITY_LABELS[c]}</option>)}</select>
        </label>
        <label className="flex flex-col">Material<input required value={f.material} onChange={(e) => setF({ ...f, material: e.target.value })} placeholder="CuZn39Pb3 brass" className={input} /></label>
        <label className="flex flex-col">Bar Ø (mm)<input type="number" step="0.5" value={f.barDiameter} onChange={(e) => setF({ ...f, barDiameter: e.target.value })} className={input} /></label>
        <label className="flex flex-col">Raw material stock
          <select value={f.stockId} onChange={(e) => setF({ ...f, stockId: e.target.value })} className={input}>
            <option value="">— none —</option>{stocks.map((s) => <option key={s.id} value={s.id}>{s.code}</option>)}
          </select>
        </label>
        <label className="flex flex-col">Consumption per piece ({unit})<input type="number" step="0.001" min={0} value={f.materialPerPiece} onChange={(e) => setF({ ...f, materialPerPiece: e.target.value })} className={input} /></label>
      </div>
      <table className="w-full text-xs">
        <thead><tr className="text-left text-slate-500"><th>Op</th><th>Operation</th><th>Machine type</th><th>Cycle (s)</th><th>Setup (min)</th><th /></tr></thead>
        <tbody>
          {f.operations.map((o, i) => (
            <tr key={i}>
              <td className="pr-1">{(i + 1) * 10}</td>
              <td><input required aria-label={`Operation ${(i + 1) * 10} name`} value={o.name} onChange={(e) => op(i, "name", e.target.value)} className={`${input} w-full`} /></td>
              <td><select aria-label={`Operation ${(i + 1) * 10} machine type`} value={o.machineCategory} onChange={(e) => op(i, "machineCategory", e.target.value)} className={input}>{MACHINE_CATEGORIES.map((c) => <option key={c}>{c}</option>)}</select></td>
              <td><input type="number" min={1} aria-label={`Operation ${(i + 1) * 10} cycle`} value={o.cycleSeconds} onChange={(e) => op(i, "cycleSeconds", e.target.value)} className={`${input} w-20`} /></td>
              <td><input type="number" min={0} aria-label={`Operation ${(i + 1) * 10} setup`} value={o.setupMinutes} onChange={(e) => op(i, "setupMinutes", e.target.value)} className={`${input} w-20`} /></td>
              <td className="whitespace-nowrap">
                <button type="button" onClick={() => move(i, -1)} title="Move up" className="px-1">↑</button>
                <button type="button" onClick={() => move(i, 1)} title="Move down" className="px-1">↓</button>
                <button type="button" onClick={() => setF({ ...f, operations: f.operations.filter((_, j) => j !== i) })} title="Remove operation" className="px-1 text-red-600">✕</button>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      <div className="flex flex-wrap items-center gap-2">
        <button type="button" onClick={() => {
          const d = COMPLEXITY_DEFAULTS[f.complexity as keyof typeof COMPLEXITY_DEFAULTS];
          setF({ ...f, operations: [...f.operations, { name: "", machineCategory: "CNC", cycleSeconds: String(d.cycleSeconds), setupMinutes: String(d.setupMinutes) }] });
        }} className="rounded border px-2 py-1">+ Operation</button>
        <button className="rounded bg-blue-600 px-3 py-1.5 text-white">Save Part</button>
        <button type="button" onClick={onCancel} className="rounded border px-3 py-1.5">Cancel</button>
        {err && <span className="text-red-700">{err}</span>}
      </div>
    </form>
  );
}
