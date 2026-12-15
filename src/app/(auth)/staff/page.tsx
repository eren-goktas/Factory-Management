"use client";
import { useEffect, useState } from "react";
import { useSession } from "next-auth/react";
import { ABSENCE_ROLES, POSITION_LABELS, STAFF_MANAGER_ROLES, type Position, type Role } from "@/lib/roles-and-statuses";
import { dateInputToMidnight, formatDate } from "@/lib/date-format";
import AddStaffForm from "@/components/AddStaffForm";
import { DateInput } from "@/components/DateInput";

type Person = { id: string; name: string; email: string; position: string; skills: string; lunchGroup: string; isActive: boolean; absences: { id: string; date: string; reason: string }[] };

const POSITION_STYLE: Record<string, string> = { USTA: "bg-violet-100 text-violet-900", OPERATOR: "bg-blue-100 text-blue-900", CIRAK: "bg-slate-100 text-slate-700" };
const MACHINE_SKILLS = ["LATHE", "CNC", "PRESS"];

/** Atölye personeli: mevki, makine yetkinlikleri, yemek grubu ve izinler. */
export default function StaffPage() {
  const { data } = useSession();
  const canEdit = ABSENCE_ROLES.includes(data?.user?.role as Role);
  const canManage = STAFF_MANAGER_ROLES.includes(data?.user?.role as Role);
  const [staff, setStaff] = useState<Person[]>([]);
  const [msg, setMsg] = useState("");
  const load = () => fetch("/api/staff").then((r) => r.json()).then((d) => Array.isArray(d) && setStaff(d));
  useEffect(() => { load(); }, []);

  async function addAbsence(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget; // React clears e.currentTarget after the await below
    const fd = new FormData(form);
    const r = await fetch("/api/absences", {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ userId: fd.get("userId"), date: dateInputToMidnight(String(fd.get("date"))).toISOString(), reason: fd.get("reason") || "Leave" }),
    });
    setMsg(r.ok ? "Leave saved. Run \"Auto-Plan\" on the affected schedule to rebuild the crew." : (await r.json()).error);
    if (r.ok) form.reset();
    load();
  }

  async function removeAbsence(id: string) {
    const r = await fetch(`/api/absences/${id}`, { method: "DELETE" });
    setMsg(r.ok ? "Leave deleted." : (await r.json()).error);
    load();
  }

  async function removePerson(s: Person) {
    if (!confirm(`Remove ${s.name}? Someone with work history is deactivated (cannot sign in, not planned) instead of deleted.`)) return;
    const r = await fetch(`/api/staff/${s.id}`, { method: "DELETE" });
    const j = await r.json();
    setMsg(!r.ok ? j.error : j.mode === "deleted" ? `${s.name} deleted.` : `${s.name} deactivated.${j.affected ? ` ${j.affected} future assignment(s) need a new crew; planners were notified.` : ""}`);
    load();
  }

  async function reactivate(s: Person) {
    const r = await fetch(`/api/staff/${s.id}`, { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ isActive: true }) });
    setMsg(r.ok ? `${s.name} is active again.` : (await r.json()).error);
    load();
  }

  const active = staff.filter((s) => s.isActive);
  const count = (p: string) => active.filter((s) => s.position === p).length;
  const lunch = (g: string) => active.filter((s) => s.lunchGroup === g).length;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-3">
        <h1 className="text-2xl font-bold">Workshop Staff</h1>
      </div>
      {canManage && <AddStaffForm onDone={(m) => { setMsg(m); load(); }} />}
      <p className="text-sm text-slate-600">
        Setters do the setups and oversee all machines. Operators and apprentices work on the machine types they are qualified for; some machines need two operators.
        Lunch is in two groups (A 12:45–13:45, B 13:45–14:45); operators of the same machine are split across groups so the machine keeps running.
        Short breaks are 15 minutes at 10:00 and 16:30.
      </p>
      <div className="flex flex-wrap gap-2 text-xs">
        {(["USTA", "OPERATOR", "CIRAK"] as Position[]).map((p) => <span key={p} className={`rounded px-2 py-1 ${POSITION_STYLE[p]}`}>{POSITION_LABELS[p]}: {count(p)}</span>)}
        <span className="rounded bg-orange-100 px-2 py-1 text-orange-900">Lunch A: {lunch("A")} · B: {lunch("B")}</span>
      </div>
      {msg && <p className="rounded bg-slate-100 p-2 text-sm">{msg}</p>}

      {canEdit && (
        <form onSubmit={addAbsence} className="flex flex-wrap items-end gap-2 rounded border bg-white p-3 text-sm">
          <label className="flex flex-col">Employee
            <select name="userId" required className="rounded border px-2 py-1">
              <option value="">Select</option>
              {active.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
            </select>
          </label>
          <label className="flex flex-col">Day<DateInput name="date" required label="Day" /></label>
          <label className="flex flex-col">Reason<input name="reason" placeholder="Annual leave, sick..." className="rounded border px-2 py-1" /></label>
          <button className="rounded bg-blue-600 px-3 py-1.5 text-white">Add Leave</button>
        </form>
      )}

      <table className="w-full rounded border bg-white text-sm">
        <thead className="bg-slate-50 text-left text-xs text-slate-500">
          <tr><th className="p-2">Name</th><th>Position</th><th>Machine skills</th><th>Other skills</th><th>Lunch</th><th>Leave (last 7 days and next 31 days)</th>{canManage && <th />}</tr>
        </thead>
        <tbody>
          {staff.map((s) => {
            const skills = s.skills.split(",").filter(Boolean);
            return (
              <tr key={s.id} className={`border-t align-top ${s.isActive ? "" : "bg-slate-50 text-slate-400"}`}>
                <td className="p-2 font-medium">{s.name}{!s.isActive && <span className="ml-1 rounded bg-slate-200 px-1 text-xs text-slate-600">inactive</span>}<div className="text-xs font-normal text-slate-400">{s.email}</div></td>
                <td className="py-2"><span className={`rounded px-1.5 text-xs ${POSITION_STYLE[s.position]}`}>{POSITION_LABELS[s.position as Position] ?? s.position}</span></td>
                <td className="py-2">{s.position === "USTA" ? <span className="text-xs text-violet-800">All machines (setup)</span> : skills.filter((k) => MACHINE_SKILLS.includes(k)).map((k) => <span key={k} className="mr-1 rounded bg-slate-100 px-1 text-xs">{k}</span>)}</td>
                <td className="py-2 text-xs text-slate-500">{skills.filter((k) => !MACHINE_SKILLS.includes(k)).join(", ")}</td>
                <td className="py-2">{s.lunchGroup}</td>
                <td className="py-2 text-xs">
                  {s.absences.map((a) => (
                    <span key={a.id} className="mr-1 inline-flex items-center gap-1 rounded bg-red-50 px-1 text-red-800">
                      {formatDate(a.date)} {a.reason}
                      {canEdit && <button onClick={() => removeAbsence(a.id)} title="Delete leave" className="text-red-600">✕</button>}
                    </span>
                  ))}
                </td>
                {canManage && (
                  <td className="py-2 pr-2 text-right text-xs">
                    {s.isActive
                      ? <button onClick={() => removePerson(s)} className="text-red-600 underline" aria-label={`Remove ${s.name}`}>Remove</button>
                      : <button onClick={() => reactivate(s)} className="text-blue-700 underline">Reactivate</button>}
                  </td>
                )}
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
