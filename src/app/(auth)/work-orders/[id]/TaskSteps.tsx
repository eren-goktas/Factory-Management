"use client";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { taskProgress } from "@/lib/task-progress";

interface Step { id: string; order: number; title: string; details: string | null; durationMinutes: number; isDone: boolean }

export default function TaskSteps({ steps: initial, canEdit }: { steps: Step[]; canEdit: boolean }) {
  const router = useRouter();
  const [steps, setSteps] = useState(initial);
  const [err, setErr] = useState("");
  const { done, percent: pct } = taskProgress(steps);

  async function toggle(s: Step) {
    setErr("");
    setSteps((p) => p.map((x) => (x.id === s.id ? { ...x, isDone: !s.isDone } : x)));
    const res = await fetch(`/api/task-steps/${s.id}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ isDone: !s.isDone }) });
    if (!res.ok) {
      setSteps((p) => p.map((x) => (x.id === s.id ? { ...x, isDone: s.isDone } : x)));
      setErr((await res.json().catch(() => ({}))).error ?? "Could not update");
    } else router.refresh();
  }

  return (
    <section className="rounded-lg border bg-white p-4">
      <div className="mb-2 flex items-center justify-between">
        <h2 className="font-semibold">Task Steps</h2>
        <span className="text-sm text-slate-600"><b className="text-base text-slate-900">{pct}%</b> done · {done}/{steps.length} steps</span>
      </div>
      <div className="mb-4 h-2 w-full rounded bg-slate-200"><div className="h-2 rounded bg-green-600 transition-all" style={{ width: `${pct}%` }} /></div>
      {err && <p className="mb-2 text-sm text-red-600">{err}</p>}
      {!steps.length ? <p className="text-sm text-slate-500">No steps defined.</p> : (
        <ul className="space-y-2">{steps.map((s) => (
          <li key={s.id} className="flex items-start gap-3 rounded border p-2">
            <input type="checkbox" className="mt-1 h-4 w-4" checked={s.isDone} disabled={!canEdit} onChange={() => toggle(s)} />
            <div className="flex-1">
              <div className={`text-sm font-medium ${s.isDone ? "text-slate-400 line-through" : ""}`}>{s.order}. {s.title}</div>
              {s.details && <div className="text-xs text-slate-600">{s.details}</div>}
            </div>
            <span className="whitespace-nowrap text-xs text-slate-500">~{s.durationMinutes} min</span>
          </li>
        ))}</ul>
      )}
    </section>
  );
}
