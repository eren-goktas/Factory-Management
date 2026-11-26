"use client";
import { useEffect, useState } from "react";
import { ROLES, ROLE_LABELS, type Role } from "@/lib/constants";

type U = { id: string; name: string; email: string; role: Role; createdAt: string };
const empty = { name: "", email: "", password: "", role: "WORKER" };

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
      <h1 className="text-2xl font-bold">Kullanıcı Yönetimi</h1>
      <form onSubmit={async (e) => { e.preventDefault(); if (await req("/api/users", "POST", f, "Kullanıcı oluşturuldu.")) setF(empty); }} className="flex flex-wrap items-end gap-2 rounded border bg-white p-3 text-sm">
        <input required placeholder="Ad Soyad" value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} className="rounded border px-2 py-1" />
        <input required type="email" placeholder="E-posta" value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} className="rounded border px-2 py-1" />
        <input required type="password" placeholder="Şifre" value={f.password} onChange={(e) => setF({ ...f, password: e.target.value })} className="rounded border px-2 py-1" />
        <select value={f.role} onChange={(e) => setF({ ...f, role: e.target.value })} className="rounded border px-2 py-1">{ROLES.map((r) => <option key={r} value={r}>{ROLE_LABELS[r]}</option>)}</select>
        <button className="rounded bg-blue-600 px-3 py-1.5 text-white">Kullanıcı Ekle</button>
      </form>
      {msg && <p className="text-sm text-slate-600">{msg}</p>}
      <table className="w-full rounded border bg-white text-sm">
        <thead className="bg-slate-100 text-left"><tr><th className="p-2">Ad</th><th className="p-2">E-posta</th><th className="p-2">Rol</th><th className="p-2"></th></tr></thead>
        <tbody>{items.map((u) => (
          <tr key={u.id} className="border-t">
            <td className="p-2">{u.name}</td><td className="p-2">{u.email}</td>
            <td className="p-2"><select value={u.role} onChange={(e) => req(`/api/users/${u.id}`, "PUT", { role: e.target.value }, "Rol güncellendi.")} className="rounded border px-1 py-0.5">{ROLES.map((r) => <option key={r} value={r}>{ROLE_LABELS[r]}</option>)}</select></td>
            <td className="p-2"><button onClick={() => confirm("Kullanıcı silinsin mi?") && req(`/api/users/${u.id}`, "DELETE", undefined, "Kullanıcı silindi.")} className="text-red-600">Sil</button></td>
          </tr>
        ))}</tbody>
      </table>
    </div>
  );
}
