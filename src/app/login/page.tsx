"use client";
import { useState } from "react";
import { signIn } from "next-auth/react";

export default function LoginPage() {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setLoading(true); setError("");
    const res = await signIn("credentials", { email, password, redirect: false });
    setLoading(false);
    if (!res || res.error) setError("E-posta veya şifre hatalı.");
    else window.location.href = "/dashboard";
  }

  return (
    <main className="flex min-h-screen items-center justify-center p-4">
      <form onSubmit={submit} className="w-full max-w-sm space-y-4 rounded-lg border bg-white p-6 shadow">
        <h1 className="text-2xl font-bold">Fabrika Yönetimi</h1>
        <p className="text-sm text-slate-500">Devam etmek için giriş yapın</p>
        <label className="block text-sm">E-posta
          <input type="email" required value={email} onChange={(e) => setEmail(e.target.value)} className="mt-1 w-full rounded border px-3 py-2" />
        </label>
        <label className="block text-sm">Şifre
          <input type="password" required value={password} onChange={(e) => setPassword(e.target.value)} className="mt-1 w-full rounded border px-3 py-2" />
        </label>
        {error && <p className="rounded bg-red-50 p-2 text-sm text-red-700">{error}</p>}
        <button disabled={loading} className="w-full rounded bg-blue-600 py-2 font-medium text-white disabled:opacity-50">{loading ? "Giriş yapılıyor..." : "Giriş Yap"}</button>
      </form>
    </main>
  );
}
