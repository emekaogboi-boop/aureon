"use client";

import { useEffect, useState } from "react";
import { type AccountProfile, profileQuery, secureFetch } from "@/src/lib/supabase";

interface Verification {
  verified: boolean;
  reason?: string;
  mt5_login?: number;
  mt5_server?: string;
}

export default function AccountManagerPanel() {
  const [account, setAccount] = useState<AccountProfile | null>(null);
  const [verify, setVerify] = useState<Verification | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    let cancelled = false;
    const load = async () => {
      try {
        const data = await secureFetch("/api/account-profiles" + profileQuery());
        if (cancelled) return;
        setAccount(data.profiles.find((p: AccountProfile) => p.id === data.active_profile_id) ?? null);
        setVerify(data.verify);
        setError("");
      } catch (e) {
        if (cancelled) return;
        setVerify(null); setAccount(null);
        setError(e instanceof Error ? e.message : "Account unavailable");
      }
    };
    load();
    const timer = setInterval(load, 15000);
    return () => { cancelled = true; clearInterval(timer); };
  }, []);

  return <div className="rounded-xl border border-slate-200 bg-white p-5 space-y-3">
    <h2 className="font-bold text-[#0B1F3A]">Account &amp; MT5 verification</h2>
    {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
    {account ? <>
      <p className="text-sm font-semibold">{account.label} · {account.category.replaceAll("_", " ")}</p>
      <div className="grid grid-cols-2 gap-3 text-sm">
        <div><p className="text-slate-500">MT5 login</p><p className="font-mono">{account.mt5_login}</p></div>
        <div><p className="text-slate-500">Broker server</p><p className="font-mono">{account.mt5_server}</p></div>
        <div><p className="text-slate-500">Binding verification</p><p className={verify?.verified ? "text-green-700" : "text-slate-600"}>{verify?.verified ? "Verified" : verify ? "Mismatch" : "Awaiting fresh bridge data"}</p></div>
        <div><p className="text-slate-500">Execution release</p><p>{account.entry_release_enabled && account.category === "PERSONAL_DEMO" ? "Eligible for demo testing" : "Locked"}</p></div>
      </div>
      <p className="text-xs text-slate-600">Account identities are administrator-managed. Select another account with the workspace selector; viewing an account does not change the MT5 terminal binding.</p>
      <h3 className="text-sm font-semibold border-t border-slate-200 pt-3">Stored risk settings</h3>
      <p className="text-sm">Risk {Number(account.risk_pct).toFixed(2)}% · Daily loss {Number(account.daily_loss_pct).toFixed(2)}% · Max drawdown {Number(account.max_dd_pct).toFixed(2)}%</p>
      <p className="text-xs text-slate-600">Read-only until the engine-side per-account risk controls are validated.</p>
    </> : <p className="text-sm text-slate-500">Awaiting account information.</p>}
  </div>;
}
