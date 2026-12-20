"use client";

import { useEffect, useState } from "react";
import { CheckCircle2, Lock, Server, ShieldAlert, UserCheck } from "lucide-react";

interface AccountProfile {
  id: string;
  label: string;
  category: string;
  mt5_login: number;
  mt5_server: string;
  risk_basis: string;
  risk_pct: number;
  daily_loss_pct: number;
  max_dd_pct: number;
  dd_mode: string;
}

interface AccountVerifyInfo {
  verified: boolean;
  mt5_login: number;
  mt5_server: string;
  expected_login: number;
  expected_server: string;
}

export default function AccountManagerPanel() {
  const [profiles, setProfiles] = useState<AccountProfile[]>([]);
  const [activeId, setActiveId] = useState<string>("exness_demo_primary");
  const [verify, setVerify] = useState<AccountVerifyInfo | null>(null);
  const [loginInput, setLoginInput] = useState<string>("");
  const [serverInput, setServerInput] = useState<string>("");
  const [busy, setBusy] = useState<boolean>(false);
  const [notice, setNotice] = useState<string | null>(null);

  useEffect(() => {
    fetch("/api/account-profiles", { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (!d) return;
        setProfiles(d.profiles ?? []);
        setActiveId(d.active_profile_id ?? "exness_demo_primary");
        setVerify(d.verify ?? null);
        const cur = (d.profiles ?? []).find((p: AccountProfile) => p.id === d.active_profile_id);
        if (cur) {
          setLoginInput(cur.mt5_login ? String(cur.mt5_login) : "");
          setServerInput(cur.mt5_server ?? "");
        }
      })
      .catch(() => {});
  }, []);

  const persistState = async (nextId: string, nextProfiles: AccountProfile[], msg: string) => {
    setBusy(true);
    setNotice(null);
    try {
      const res = await fetch("/api/account-profiles", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ active_profile_id: nextId, profiles: nextProfiles }),
      });
      if (res.ok) {
        setActiveId(nextId);
        setProfiles(nextProfiles);
        setNotice(msg);
      }
    } finally {
      setBusy(false);
    }
  };

  const handleSelectProfile = (p: AccountProfile) => {
    setLoginInput(p.mt5_login ? String(p.mt5_login) : "");
    setServerInput(p.mt5_server ?? "");
    persistState(p.id, profiles, `Switched to ${p.label}. Master Gate automatically disarmed for safety.`);
  };

  const handleSaveBinding = () => {
    const updated = profiles.map((p) =>
      p.id === activeId
        ? { ...p, mt5_login: Number(loginInput) || 0, mt5_server: serverInput.trim() }
        : p
    );
    persistState(activeId, updated, "Updated MT5 login/server binding. Master Gate disarmed until verified.");
  };

  const activeProfile = profiles.find((p) => p.id === activeId);

  return (
    <div className="rounded-xl border border-slate-200 bg-white p-4 sm:p-5 shadow-sm space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <UserCheck className="w-4 h-4 text-[#1D4ED8]" />
          <h2 className="text-sm font-bold uppercase tracking-wide text-[#0B1F3A]">Account Manager &amp; MT5 Verification</h2>
        </div>
        <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded text-[10px] font-mono font-bold bg-[#0B1F3A] text-white">
          <Lock className="w-3 h-3" /> DEMO GATE LOCKED
        </span>
      </div>

      {notice && (
        <div className="rounded-lg border border-[#1D4ED8]/30 bg-blue-50 px-3 py-2 text-xs text-[#0B1F3A] font-medium">
          {notice}
        </div>
      )}

      <div className="grid grid-cols-1 md:grid-cols-3 gap-2.5">
        {profiles.map((p) => {
          const isSel = p.id === activeId;
          return (
            <button
              key={p.id}
              type="button"
              disabled={busy}
              onClick={() => handleSelectProfile(p)}
              className={`text-left rounded-lg border p-3 transition-colors ${isSel ? "border-[#1D4ED8] bg-blue-50/60" : "border-slate-200 bg-[#F8FAFC] hover:border-slate-300"}`}
            >
              <div className="flex items-center justify-between gap-1">
                <span className="text-xs font-bold text-[#0B1F3A]">{p.label}</span>
                <span className={`px-1.5 py-0.5 rounded text-[9px] font-mono font-bold ${isSel ? "bg-[#1D4ED8] text-white" : "bg-slate-200 text-[#64748B]"}`}>
                  {p.category.replace("PROP_", "")}
                </span>
              </div>
              <p className="text-[11px] font-mono text-[#64748B] mt-1">
                Risk {p.risk_pct.toFixed(2)}% ({p.risk_basis}) &bull; DD {p.dd_mode}
              </p>
            </button>
          );
        })}
      </div>

      {activeProfile && (
        <div className="rounded-lg border border-slate-200 bg-[#F8FAFC] p-3 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
            <span className="font-bold text-[#0B1F3A] flex items-center gap-1.5">
              <Server className="w-3.5 h-3.5 text-[#1D4ED8]" /> MT5 Terminal Binding ({activeProfile.label})
            </span>
            {verify ? (
              <span className={`inline-flex items-center gap-1 font-mono text-[11px] font-bold ${verify.verified ? "text-[#16A34A]" : "text-[#DC2626]"}`}>
                {verify.verified ? <CheckCircle2 className="w-3.5 h-3.5" /> : <ShieldAlert className="w-3.5 h-3.5" />}
                {verify.verified ? `VERIFIED (${verify.mt5_login} @ ${verify.mt5_server})` : `MISMATCH (MT5: ${verify.mt5_login} @ ${verify.mt5_server})`}
              </span>
            ) : (
              <span className="font-mono text-[11px] text-[#64748B]">AWAITING BRIDGE HEARTBEAT</span>
            )}
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
            <input value={loginInput} onChange={(e) => setLoginInput(e.target.value)} placeholder="Expected MT5 Login (0 = any)" className="rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-mono text-[#0B1F3A]" />
            <input value={serverInput} onChange={(e) => setServerInput(e.target.value)} placeholder="Expected MT5 Server (e.g. Exness-MT5Trial10)" className="rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-mono text-[#0B1F3A]" />
            <button type="button" disabled={busy} onClick={handleSaveBinding} className="rounded-md bg-[#0B1F3A] hover:bg-slate-800 text-white text-xs font-semibold px-3 py-1.5">
              Save &amp; Verify Binding
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
