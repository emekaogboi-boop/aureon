"use client";
import AccountManagerPanel from "@/src/components/AccountManagerPanel";

import { useState, useEffect } from "react";
import { fetchConfig, updateConfig, ConfigData } from "@/src/lib/api";
import { Save, ShieldAlert } from "lucide-react";

const DEFAULT_CFG: ConfigData = {
  allowLiveTrading: false,
  riskPerTradePct: 1.0,
  maxDailyLossPct: 10.0,
  maxDrawdownPct: 0.0,
  maxSpreadPts: 500,
  sessionStartUtc: "00:00",
  sessionEndUtc: "23:59",
};

export default function RiskGateControls() {
  const [config, setConfig] = useState<ConfigData>(DEFAULT_CFG);
  const [confirmPhrase, setConfirmPhrase] = useState("");
  const [saving, setSaving] = useState(false);
  const [msg, setMsg] = useState("");

  useEffect(() => {
    fetchConfig().then(setConfig).catch(() => {});
  }, []);

  const handleChange = (k: keyof ConfigData, v: string | number | boolean) => {
    setConfig((prev) => ({ ...prev, [k]: v }));
  };

  const applyPreset = (preset: "PERSONAL_LIVE" | "PROP_FIRM") => {
    if (preset === "PERSONAL_LIVE") {
      setConfig((prev) => ({ ...prev, riskPerTradePct: 1.0, maxDailyLossPct: 10.0, maxDrawdownPct: 0.0, sessionStartUtc: "00:00", sessionEndUtc: "23:59" }));
    } else {
      setConfig((prev) => ({ ...prev, riskPerTradePct: 0.1, maxDailyLossPct: 1.5, maxDrawdownPct: 5.0, sessionStartUtc: "00:00", sessionEndUtc: "23:59" }));
    }
  };

  const handleSave = async () => {
    if (config.allowLiveTrading && confirmPhrase.trim() !== "I_ACCEPT_LIVE_RISK") {
      setMsg("Type exact phrase I_ACCEPT_LIVE_RISK to unlock LIVE mode");
      return;
    }
    setSaving(true);
    setMsg("");
    try {
      await updateConfig(config, config.allowLiveTrading ? confirmPhrase.trim() : undefined);
      setMsg("Saved configuration");
      setTimeout(() => setMsg(""), 3000);
    } catch (err) {
      setMsg(err instanceof Error ? err.message : "Failed to save");
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#F8FAFC] text-[#0B1F3A]">
      <div className="mx-auto max-w-5xl px-4 py-8 sm:px-6 lg:px-8 space-y-6">
        <AccountManagerPanel />
        <div className="flex flex-wrap items-center justify-between gap-4 mb-6">
          <div>
            <h1 className="text-3xl font-bold text-[#0B1F3A]">Risk &amp; Gate Controls</h1>
            <p className="text-sm text-slate-600 mt-1">Configure deterministic guardrails and Two-Key Live Safety Gate</p>
          </div>
          <div className="flex items-center gap-2">
            <button type="button" onClick={() => applyPreset("PERSONAL_LIVE")} className="px-3 py-1.5 rounded-lg text-xs font-mono font-semibold bg-[#1D4ED8] text-white hover:bg-blue-700">Cash Live / Demo (1.0%)</button>
            <button type="button" onClick={() => applyPreset("PROP_FIRM")} className="px-3 py-1.5 rounded-lg text-xs font-mono font-semibold bg-[#0B1F3A] text-white hover:bg-slate-800">Prop Firm (0.10%)</button>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-6 mb-6">
          <div className="rounded-xl border border-slate-200 bg-white p-6 space-y-3">
            <h2 className="text-base font-bold text-[#0B1F3A]">Capital &amp; Drawdown Limits</h2>
            <div>
              <label className="text-xs font-semibold text-slate-600 uppercase block mb-1">Risk per Trade (%)</label>
              <input type="number" value={config.riskPerTradePct} onChange={(e) => handleChange("riskPerTradePct", parseFloat(e.target.value) || 0)} step="0.05" className="w-full px-3 py-2 border border-slate-300 rounded-lg bg-[#F8FAFC] font-mono" />
            </div>
            <div>
              <label className="text-xs font-semibold text-slate-600 uppercase block mb-1">Max Daily Loss (%)</label>
              <input type="number" value={config.maxDailyLossPct} onChange={(e) => handleChange("maxDailyLossPct", parseFloat(e.target.value) || 0)} step="0.1" className="w-full px-3 py-2 border border-slate-300 rounded-lg bg-[#F8FAFC] font-mono" />
            </div>
            <div>
              <label className="text-xs font-semibold text-slate-600 uppercase block mb-1">Max Drawdown (% &mdash; 0 = Disabled)</label>
              <input type="number" value={config.maxDrawdownPct} onChange={(e) => handleChange("maxDrawdownPct", parseFloat(e.target.value) || 0)} step="0.1" className="w-full px-3 py-2 border border-slate-300 rounded-lg bg-[#F8FAFC] font-mono" />
            </div>
          </div>

          <div className="rounded-xl border border-slate-200 bg-white p-6 space-y-3">
            <h2 className="text-base font-bold text-[#0B1F3A]">Session &amp; Spread Filters</h2>
            <div>
              <label className="text-xs font-semibold text-slate-600 uppercase block mb-1">Session Start (UTC)</label>
              <input type="time" value={config.sessionStartUtc} onChange={(e) => handleChange("sessionStartUtc", e.target.value)} className="w-full px-3 py-2 border border-slate-300 rounded-lg bg-[#F8FAFC] font-mono" />
            </div>
            <div>
              <label className="text-xs font-semibold text-slate-600 uppercase block mb-1">Session End (UTC)</label>
              <input type="time" value={config.sessionEndUtc} onChange={(e) => handleChange("sessionEndUtc", e.target.value)} className="w-full px-3 py-2 border border-slate-300 rounded-lg bg-[#F8FAFC] font-mono" />
            </div>
            <div>
              <label className="text-xs font-semibold text-slate-600 uppercase block mb-1">Max Spread (Broker Points)</label>
              <input type="number" value={config.maxSpreadPts} onChange={(e) => handleChange("maxSpreadPts", parseFloat(e.target.value) || 0)} step="10" className="w-full px-3 py-2 border border-slate-300 rounded-lg bg-[#F8FAFC] font-mono" />
            </div>
          </div>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-6 mb-6 space-y-4">
          <label className="flex items-center gap-3 cursor-pointer">
            <input type="checkbox" checked={config.allowLiveTrading} onChange={(e) => handleChange("allowLiveTrading", e.target.checked)} className="w-5 h-5 accent-[#DC2626]" />
            <span className="text-sm font-bold text-[#0B1F3A]">Key 1: Allow Live Execution ({config.allowLiveTrading ? "LIVE ARMED" : "DEMO LOCKED"})</span>
          </label>
          {config.allowLiveTrading && (
            <div className="rounded-lg border border-[#DC2626]/40 bg-red-50 p-4 space-y-2">
              <div className="flex items-center gap-2 text-xs font-bold text-[#DC2626] uppercase"><ShieldAlert className="h-4 w-4" />Key 2: Type I_ACCEPT_LIVE_RISK to authorize real capital</div>
              <input type="text" value={confirmPhrase} onChange={(e) => setConfirmPhrase(e.target.value)} placeholder="I_ACCEPT_LIVE_RISK" className="w-full px-3 py-2 border border-[#DC2626]/50 rounded-lg bg-white font-mono text-sm" />
            </div>
          )}
        </div>

        <div className="flex items-center gap-3">
          <button onClick={handleSave} disabled={saving} className="flex items-center gap-2 px-6 py-2.5 bg-[#1D4ED8] text-white rounded-lg text-sm font-semibold hover:bg-blue-700">
            <Save className="h-4 w-4" />
            {saving ? "Saving..." : "Save Controls"}
          </button>
          {msg && <span className="text-xs font-mono font-semibold text-[#1D4ED8]">{msg}</span>}
        </div>
      </div>
    </div>
  );
}
