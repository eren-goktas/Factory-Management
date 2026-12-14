"use client";
import { useEffect, useState } from "react";
import { POSITIONS, POSITION_LABELS, ROLES, ROLE_LABELS, type Role } from "@/lib/roles-and-statuses";

type U = { id: string; name: string; email: string; role: Role; position: string; lunchGroup: string; skills: string; createdAt: string };
const empty = { name: "", email: "", password: "", role: "WORKER", position: "" };

export default function UsersPage() {
  const [items, setItems] = useState<U[]>([]);
  const [f, setF] = useState(empty);
  const [msg, setMsg] = useState("");
  const load = () => fetch("/api/users").then((r) => r.json()).then((d) => Array.isArray(d) ? setItems(d) : setMsg(d.error));
  useEffect(() => { load(); }, []);

  async function req(url: string, method: string, body?: unknown, ok = "") {
    const r = await fetch(url, { method, headers: { "Content-Type": "application/json" }, body: body ? JSON.stringify(body) : undefined });
    setMsg(r.ok ? ok : (await r.json()).error); load(); return r.ok;
  }

  return (
    <div className="space-y-4">
      <h1 className="text-2xl font-bold">User Management</h1>
      <form onSubmit={async (e) => { e.preventDefault(); if (await req("/api/users", "POST", f, "User created.")) setF(empty); }} className="flex flex-wrap items-end gap-2 rounded border bg-white p-3 text-sm">
        <input required placeholder="Full name" value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} className="rounded border px-2 py-1" />
        <input required type="email" placeholder="E-posta" value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} className="rounded border px-2 py-1" />
        <input required type="password" minLength={8} placeholder="Password (min 8 characters)" value={f.password} onChange={(e) => setF({ ...f, password: e.target.value })} className="rounded border px-2 py-1" />
        <select value={f.role} onChange={(e) => setF({ ...f, role: e.target.value })} className="rounded border px-2 py-1">{ROLES.map((r) => <option key={r} value={r}>{ROLE_LABELS[r]}</option>)}</select>
        <select aria-label="Mevki" value={f.position} onChange={(e) => setF({ ...f, position: e.target.value })} className="rounded border px-2 py-1">
          <option value="">No position (office)</option>{POSITIONS.map((p) => <option key={p} value={p}>{POSITION_LABELS[p]}</option>)}
        </select>
        <button className="rounded bg-blue-600 px-3 py-1.5 text-white">Add User</button>
      </form>
      {msg && <p className="text-sm text-slate-600">{msg}</p>}
      <table className="w-full rounded border bg-white text-sm">
        <thead className="bg-slate-100 text-left"><tr><th className="p-2">Name</th><th className="p-2">Email</th><th className="p-2">Role</th><th className="p-2">Position</th><th className="p-2">Lunch</th><th className="p-2">Skills</th><th className="p-2"></th></tr></thead>
        <tbody>{items.map((u) => (
          <tr key={u.id} className="border-t">
            <td className="p-2">{u.name}</td><td className="p-2">{u.email}</td>
            <td className="p-2"><select value={u.role} onChange={(e) => req(`/api/users/${u.id}`, "PUT", { role: e.target.value }, "Role updated.")} className="rounded border px-1 py-0.5">{ROLES.map((r) => <option key={r} value={r}>{ROLE_LABELS[r]}</option>)}</select></td>
            <td className="p-2"><select aria-label={`${u.name} position`} value={u.position} onChange={(e) => req(`/api/users/${u.id}`, "PUT", { position: e.target.value }, "Position updated.")} className="rounded border px-1 py-0.5">
              <option value="">—</option>{POSITIONS.map((p) => <option key={p} value={p}>{POSITION_LABELS[p]}</option>)}</select></td>
            <td className="p-2"><select aria-label={`${u.name} lunch group`} value={u.lunchGroup} onChange={(e) => req(`/api/users/${u.id}`, "PUT", { lunchGroup: e.target.value }, "Lunch group updated.")} className="rounded border px-1 py-0.5"><option>A</option><option>B</option></select></td>
            <td className="p-2"><input aria-label={`${u.name} skills`} defaultValue={u.skills} placeholder="LATHE,CNC,PRESS" onBlur={(e) => e.target.value !== u.skills && req(`/api/users/${u.id}`, "PUT", { skills: e.target.value }, "Skills updated.")} className="w-48 rounded border px-1 py-0.5 text-xs" /></td>
            <td className="p-2"><button onClick={() => confirm("Delete this user?") && req(`/api/users/${u.id}`, "DELETE", undefined, "User deleted.")} className="text-red-600">Delete</button></td>
          </tr>
        ))}</tbody>
      </table>
    </div>
  );
}
