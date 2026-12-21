"use client";

import { useCallback, useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import type { AccountProfile } from "@/src/lib/supabase";
import AureonLogo from "@/src/components/AureonLogo";
import Navigation from "@/src/components/Navigation";
import ThemeToggle from "@/src/components/ThemeToggle";
import { ErrorBanner } from "@/src/components/ui";
import { Lock } from "lucide-react";

export default function AuthGate({ children }: { children: ReactNode }) {
  const [profiles, setProfiles] = useState<AccountProfile[] | null>(null);
  const [selected, setSelected] = useState("");
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const sessionSequence = useRef(0);

  const accept = useCallback((items: AccountProfile[]) => {
    const stored = window.sessionStorage.getItem("aureon_selected_profile_id");
    const next = items.some(p => p.id === stored) ? stored! : items[0]?.id ?? "";
    window.sessionStorage.setItem("aureon_selected_profile_id", next);
    setSelected(next);
    setProfiles(items);
  }, []);

  const check = useCallback(async () => {
    const run = ++sessionSequence.current;
    try {
      const res = await fetch("/api/session", { cache: "no-store" });
      if (run !== sessionSequence.current) return;
      if (!res.ok) {
        setProfiles(null);
        if (res.status !== 401) setError("Secure workspace unavailable. Contact the administrator.");
        return;
      }
      const data = await res.json();
      if (run !== sessionSequence.current) return;
      accept(data.profiles ?? []);
      setError("");
    } catch {
      if (run !== sessionSequence.current) return;
      setProfiles(null);
      setError("Could not verify the session.");
    } finally { if (run === sessionSequence.current) setLoading(false); }
  }, [accept]);

  useEffect(() => {
    check();
    const timer = setInterval(check, 60000);
    const expire = () => { ++sessionSequence.current; setLoading(false); setProfiles(null); setSelected(""); setError("Session expired. Sign in again."); };
    window.addEventListener("aureon-session-expired", expire);
    return () => { clearInterval(timer); window.removeEventListener("aureon-session-expired", expire); };
  }, [check]);

  async function signIn(event: FormEvent) {
    event.preventDefault();
    if (busy) return;
    ++sessionSequence.current; setBusy(true); setError("");
    try {
      const res = await fetch("/api/session", { method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email, password }), cache: "no-store" });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? "Sign in failed");
      ++sessionSequence.current; accept(data.profiles ?? []);
    } catch (e) { setError(e instanceof Error ? e.message : "Sign in failed"); }
    finally { setBusy(false); setPassword(""); }
  }

  async function signOut() {
    ++sessionSequence.current;
    try {
      const response = await fetch("/api/session", { method: "DELETE", cache: "no-store" });
      if (!response.ok) throw new Error();
      ++sessionSequence.current;
      window.sessionStorage.removeItem("aureon_selected_profile_id");
      setProfiles(null); setSelected(""); setError("");
    } catch { setError("Sign out failed. Please try again."); }
  }

  if (loading) return <div className="au-signin-main" style={{ minHeight: "100dvh" }}><div className="au-row"><Lock size={18} className="au-accent" />Verifying secure session…</div></div>;
  if (!profiles) return (
    <div className="au-signin">
      <div className="au-signin-brand">
        <div className="au-row"><AureonLogo className="au-brand-icon" /><span className="au-wordmark">AUREON</span></div>
        <h1>Demo trading workspace</h1>
        <p>Authorized accounts only. Monitor setups, account data and trade decisions without enabling live or prop execution.</p>
        <div className="au-sandbox"><Lock size={16} />Demo-only development</div>
      </div>
      <div className="au-signin-main">
        <div className="au-signin-theme"><ThemeToggle /></div>
        <form onSubmit={signIn} className="au-card au-signin-form">
          <div><h2>Sign in</h2><p className="au-muted au-small">Use your authorized AUREON account.</p></div>
          <label className="au-field">Email<input required type="email" autoComplete="username" value={email} onChange={e => setEmail(e.target.value)} className="au-input" /></label>
          <label className="au-field">Password<input required type="password" autoComplete="current-password" value={password} onChange={e => setPassword(e.target.value)} className="au-input" /></label>
          <ErrorBanner message={error} />
          <button disabled={busy} type="submit" className="au-btn au-btn-primary">{busy ? "Signing in…" : "Sign in securely"}</button>
        </form>
      </div>
    </div>
  );
  return <Navigation profiles={profiles} selected={selected} error={error} onSignOut={signOut} onSelect={id => {
    if (!profiles.some(p => p.id === id)) return;
    window.sessionStorage.setItem("aureon_selected_profile_id", id);
    setSelected(id);
  }}>{children}</Navigation>;
}
