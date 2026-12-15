"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";

const PRIO: Record<string, string> = { URGENT: "bg-red-600 text-white", HIGH: "bg-orange-100 text-orange-800", MEDIUM: "bg-yellow-100 text-yellow-800", LOW: "bg-slate-100 text-slate-700" };
const PRIO_TR: Record<string, string> = { URGENT: "Urgent", HIGH: "High", MEDIUM: "Medium", LOW: "Low" };
const TYPE_TR: Record<string, string> = { PRODUCTION: "Production", MAINTENANCE: "Maintenance", BREAKDOWN: "Breakdown" };
const fmt = (s: string | null) => (s ? new Date(s).toLocaleString("en-GB", { timeZone: "Europe/Istanbul", dateStyle: "short", timeStyle: "short" }) : "—");

export interface CardItem {
  id: string; code: string; title: string; description: string; priority: string; type: string; machine: string;
  plannedStart: string | null; plannedEnd: string | null; aiScore: number | null; aiReason: string | null;
  suggestedId: string | null; suggestedName: string; workerId: string | null; workerName: string | null; requiredSkills: string; stepCount: number;
  /** Current score of each available technician (same rules as the AI). Missing = on leave or inactive in this period. */
  scores: Record<string, { score: number; reasons: string[] }>;
}

/** One technician's score and its reasons, for side-by-side comparison. */
function ScoreBox({ title, name, s, tone }: { title: string; name: string; s: { score: number; reasons: string[] } | undefined; tone: string }) {
  return (
    <div className={`flex-1 rounded p-2 ${tone}`}>
      <div className="font-medium">{title}</div>
      <div>{name} · <b>Score: {s ? s.score : "—"}</b></div>
      {s ? <ul className="mt-1 list-disc pl-4 text-slate-600">{s.reasons.map((r) => <li key={r}>{r}</li>)}</ul>
        : <p className="mt-1 text-red-700">Not available in this period (on leave or inactive).</p>}
    </div>
  );
}

export default function ApprovalCard({ mode, item, techs }: { mode: "PLANNER" | "MANAGER"; item: CardItem; techs: { id: string; name: string; skills: string }[] }) {
  const router = useRouter();
  const [workerId, setWorkerId] = useState(item.suggestedId ?? "");
  const [comment, setComment] = useState("");
  const [busy, setBusy] = useState(false);
  const chosenId = mode === "PLANNER" ? workerId : item.workerId ?? "";
  const ai = item.suggestedId ? item.scores[item.suggestedId] : undefined;
  const chosen = chosenId ? item.scores[chosenId] : undefined;
  const diff = ai && chosen ? chosen.score - ai.score : null;
  const [err, setErr] = useState("");

  async function act(approve: boolean) {
    setBusy(true); setErr("");
    const action = `${mode}_${approve ? "APPROVE" : "REJECT"}`;
    const res = await fetch("/api/approve", { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ workOrderId: item.id, action, workerId: mode === "PLANNER" ? workerId : undefined, comment: comment || undefined }) });
    setBusy(false);
    if (!res.ok) { setErr((await res.json().catch(() => ({}))).error ?? "Action failed"); return; }
    router.refresh();
  }

  return (
    <div className={`space-y-2 rounded-lg border bg-white p-4 ${item.priority === "URGENT" ? "border-red-400" : ""}`}>
      <div className="flex items-start justify-between gap-2">
        <div>
          <Link href={`/work-orders/${item.id}`} className="font-semibold text-blue-700 hover:underline">{item.code} — {item.title}</Link>
          <div className="text-xs text-slate-500">{TYPE_TR[item.type] ?? item.type} · Machine: {item.machine} · {item.stepCount} steps</div>
        </div>
        <span className={`rounded px-2 py-0.5 text-xs font-medium ${PRIO[item.priority] ?? ""}`}>{PRIO_TR[item.priority] ?? item.priority}</span>
      </div>
      <p className="text-sm text-slate-700">{item.description}</p>
      <div className="text-xs text-slate-600">Plan: {fmt(item.plannedStart)} → {fmt(item.plannedEnd)} · Required skill: {item.requiredSkills || "—"}</div>
      {chosenId && chosenId !== item.suggestedId ? (
        <div className="space-y-1 text-xs">
          <div className="flex gap-2">
            <ScoreBox title="AI suggestion" name={item.suggestedName} s={ai} tone="bg-blue-50" />
            <ScoreBox title={mode === "PLANNER" ? "Your choice" : "Planner's choice"} name={techs.find((t) => t.id === chosenId)?.name ?? "—"} s={chosen} tone="bg-amber-50" />
          </div>
          {diff != null && (
            <p className={`font-medium ${diff > 0 ? "text-emerald-700" : diff < 0 ? "text-red-700" : "text-slate-700"}`}>
              {diff > 0 ? `Your choice scores ${diff} points higher than the AI suggestion.` : diff < 0 ? `The AI suggestion scores ${-diff} points higher.` : "Both score the same."}
            </p>
          )}
        </div>
      ) : (
        <div className="rounded bg-blue-50 p-2 text-xs">
          <div><b>AI suggestion:</b> {item.suggestedName} · <b>Score:</b> {ai?.score ?? item.aiScore ?? "—"}</div>
          {ai ? <ul className="mt-1 list-disc pl-4 text-slate-600">{ai.reasons.map((r) => <li key={r}>{r}</li>)}</ul>
            : item.aiReason && <div className="mt-1 text-slate-600">Reason: {item.aiReason}</div>}
        </div>
      )}
      {mode === "PLANNER" ? (
        <label className="block text-sm">Technician
          <select className="mt-1 w-full rounded border p-1.5 text-sm" value={workerId} onChange={(e) => setWorkerId(e.target.value)}>
            {techs.map((t) => <option key={t.id} value={t.id}>{t.name}{t.id === item.suggestedId ? " (AI suggestion)" : ""} — score {item.scores[t.id]?.score ?? "n/a"} — {t.skills}</option>)}
          </select>
        </label>
      ) : (
        <div className="text-sm">Technician assigned by planner: <b>{item.workerName ?? "—"}</b></div>
      )}
      <input className="w-full rounded border p-1.5 text-sm" placeholder="Comment (optional)" value={comment} onChange={(e) => setComment(e.target.value)} />
      {err && <p className="text-sm text-red-600">{err}</p>}
      <div className="flex gap-2">
        <button disabled={busy} onClick={() => act(true)} className="rounded bg-green-600 px-3 py-1.5 text-sm text-white hover:bg-green-700 disabled:opacity-50">{mode === "PLANNER" ? "Approve & Send to Manager" : "Approve & Activate"}</button>
        <button disabled={busy} onClick={() => act(false)} className="rounded border border-red-300 px-3 py-1.5 text-sm text-red-700 hover:bg-red-50 disabled:opacity-50">Reject</button>
      </div>
    </div>
  );
}
