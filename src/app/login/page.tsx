"use client";
import { useState } from "react";
import { signIn } from "next-auth/react";

// Team poster: the original name band is cropped away and replaced with the team members (left to right).
const TEAM: { first: string; last: string; left: string }[] = [
  { first: "Mert", last: "Türkoğlu", left: "14%" },
  { first: "Arda Efe", last: "Turhan", left: "31.5%" },
  { first: "Eren", last: "Göktaş", left: "50%" },
  { first: "Beren", last: "Fıçıcı", left: "68.5%" },
  { first: "Serhat Nazım", last: "Yeşilyurt", left: "86.5%" },
];
const NAME_BAND = 62 / 313; // height of the original name band in the 600×313 image

function TeamPoster() {
  return (
    <figure className="overflow-hidden rounded-lg border border-slate-700 bg-[#3b3f45] shadow-lg">
      <div className="relative h-14">
        {TEAM.map((t) => (
          <div key={t.last} className="absolute top-2 -translate-x-1/2 text-center font-extrabold uppercase leading-tight tracking-wide text-white drop-shadow"
            style={{ left: t.left, fontSize: "0.68rem" }}>
            {t.first.toLocaleUpperCase("tr-TR")}<br />{t.last.toLocaleUpperCase("tr-TR")}
          </div>
        ))}
      </div>
      <div className="relative w-full overflow-hidden" style={{ aspectRatio: `600 / ${313 - 62}` }}>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src="/images/masked-five.png" alt="Masked Five team" className="absolute left-0 w-full" style={{ top: `-${(NAME_BAND / (1 - NAME_BAND)) * 100}%` }} />
      </div>
      <figcaption className="bg-slate-900 py-2 text-center text-3xl font-black uppercase tracking-[0.3em] text-white">Masked Five</figcaption>
    </figure>
  );
}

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
    if (!res || res.error) setError("Incorrect email or password.");
    else window.location.href = "/dashboard";
  }

  return (
    <main className="flex min-h-screen flex-col items-center justify-center gap-6 p-4">
      <div className="w-full max-w-xl"><TeamPoster /></div>
      <form onSubmit={submit} className="w-full max-w-sm space-y-4 rounded-lg border bg-white p-6 shadow">
        <h1 className="text-2xl font-bold">Factory Management</h1>
        <p className="text-sm text-slate-500">Sign in to continue</p>
        <label className="block text-sm">Email
          <input type="email" required value={email} onChange={(e) => setEmail(e.target.value)} className="mt-1 w-full rounded border px-3 py-2" />
        </label>
        <label className="block text-sm">Password
          <input type="password" required value={password} onChange={(e) => setPassword(e.target.value)} className="mt-1 w-full rounded border px-3 py-2" />
        </label>
        {error && <p className="rounded bg-red-50 p-2 text-sm text-red-700">{error}</p>}
        <button disabled={loading} className="w-full rounded bg-blue-600 py-2 font-medium text-white disabled:opacity-50">{loading ? "Signing in..." : "Sign In"}</button>
      </form>
    </main>
  );
}
