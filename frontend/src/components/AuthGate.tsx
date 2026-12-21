"use client";

import { useCallback, useEffect, useState, type FormEvent, type ReactNode } from "react";
import type { AccountProfile } from "@/src/lib/supabase";
import AureonLogo from "@/src/components/AureonLogo";

export default function AuthGate({ children }: { children: ReactNode }) {
  const [profiles, setProfiles] = useState<AccountProfile[] | null>(null);
  const [selected, setSelected] = useState("");
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");

  const accept = useCallback((items: AccountProfile[]) => {
    const stored = window.sessionStorage.getItem("aureon_selected_profile_id");
    const next = items.some(p => p.id === stored) ? stored! : items[0]?.id ?? "";
    window.sessionStorage.setItem("aureon_selected_profile_id", next);
    setSelected(next);
    setProfiles(items);
  }, []);

  const check = useCallback(async () => {
    try {
      const res = await fetch("/api/session", { cache: "no-store" });
      if (!res.ok) {
        setProfiles(null);
        if (res.status !== 401) setError("Secure workspace unavailable. Contact the administrator.");
        return;
      }
      const data = await res.json();
      accept(data.profiles ?? []);
      setError("");
    } catch {
      setProfiles(null);
      setError("Could not verify the session.");
    } finally { setLoading(false); }
  }, [accept]);

  useEffect(() => {
    check();
    const timer = setInterval(check, 60000);
    const expire = () => { setProfiles(null); setSelected(""); setError("Session expired. Sign in again."); };
    window.addEventListener("aureon-session-expired", expire);
    return () => { clearInterval(timer); window.removeEventListener("aureon-session-expired", expire); };
  }, [check]);

  async function signIn(event: FormEvent) {
    event.preventDefault();
    setBusy(true); setError("");
    try {
      const res = await fetch("/api/session", { method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email, password }), cache: "no-store" });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? "Sign in failed");
      accept(data.profiles ?? []);
    } catch (e) { setError(e instanceof Error ? e.message : "Sign in failed"); }
    finally { setBusy(false); setPassword(""); }
  }

  async function signOut() {
    try {
      const response = await fetch("/api/session", { method: "DELETE", cache: "no-store" });
      if (!response.ok) throw new Error();
      window.sessionStorage.removeItem("aureon_selected_profile_id");
      setProfiles(null); setSelected(""); setError("");
    } catch { setError("Sign out failed. Please try again."); }
  }

  if (loading) return <div className="min-h-screen grid place-items-center bg-[#0B1F3A] text-white">Verifying secure session…</div>;
  if (!profiles) return (
    <div className="min-h-screen grid place-items-center bg-[#0B1F3A] p-6">
      <form onSubmit={signIn} className="w-full max-w-md space-y-5 rounded-2xl bg-white p-8 shadow-xl">
        <div className="flex items-center gap-3"><AureonLogo className="w-10 h-10" /><h1 className="text-xl font-bold text-[#0B1F3A] tracking-widest">AUREON</h1></div>
        <div><h2 className="text-lg font-bold">Secure sign in</h2><p className="text-sm text-slate-600">Use your authorized AUREON account.</p></div>
        <label className="block text-sm font-medium">Email<input required type="email" autoComplete="username" value={email} onChange={e => setEmail(e.target.value)} className="mt-1 w-full rounded border border-slate-300 p-2" /></label>
        <label className="block text-sm font-medium">Password<input required type="password" autoComplete="current-password" value={password} onChange={e => setPassword(e.target.value)} className="mt-1 w-full rounded border border-slate-300 p-2" /></label>
        {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
        <button disabled={busy} type="submit" className="w-full rounded-lg bg-[#1D4ED8] py-2.5 font-semibold text-white disabled:opacity-50">{busy ? "Signing in…" : "Sign in"}</button>
      </form>
    </div>
  );

  const account = profiles.find(p => p.id === selected);
  return <>
    <div className="bg-[#0B1F3A] text-white px-4 py-2 flex flex-wrap gap-3 items-center justify-between border-b border-slate-700">
      <label className="flex flex-wrap items-center gap-2 text-xs">Account
        <select value={selected} onChange={e => {
          window.sessionStorage.setItem("aureon_selected_profile_id", e.target.value); setSelected(e.target.value);
        }} className="rounded bg-slate-800 border border-slate-600 p-1.5">
          {profiles.map(p => <option key={p.id} value={p.id}>{p.label} · {p.category.replaceAll("_", " ")} · #{p.mt5_login}</option>)}
        </select>
      </label>
      <div className="flex items-center gap-3 text-xs">
        <span className="text-slate-300">{account?.entry_release_enabled && account.category === "PERSONAL_DEMO" ? "Personal demo release eligible" : "Execution locked"}</span>
        <button onClick={signOut} className="rounded border border-slate-500 px-3 py-1.5 hover:bg-slate-700">Sign out</button>
      </div>
    </div>
    {error && <p role="alert" className="bg-red-50 text-red-700 p-3">{error}</p>}
    {account ? <div key={selected} className="flex flex-col flex-1">{children}</div> : <p className="p-6">No trading account is assigned. Contact the administrator.</p>}
  </>;
}
