"use client";

import { useState, useEffect } from "react";
import { fetchConfig, updateConfig, ConfigData } from "@/src/lib/api";
import { Save } from "lucide-react";

export default function RiskGateControls() {
  const [config, setConfig] = useState<ConfigData | null>(null);
  const [saving, setSaving] = useState(false);
  const [msg, setMsg] = useState("");

  useEffect(() => {
    fetchConfig().then(setConfig).catch();
  }, []);

  const handleChange = (k: keyof ConfigData, v: string | number | boolean) => {
    if (config) setConfig({ ...config, [k]: v });
  };

  const handleSave = async () => {
    if (!config) return;
    setSaving(true);
    setMsg("");
    try {
      const key = config.allowLiveTrading ? prompt("Confirm: AUREON_CONFIRM_LIVE=I_ACCEPT_LIVE_RISK") : undefined;
      await updateConfig(config, key || undefined);
      setMsg("✓ Saved");
      setTimeout(() => setMsg(""), 3000);
    } catch (err) {
      const message = err instanceof Error ? err.message : "Failed";
      setMsg("✗ " + message);
    } finally {
      setSaving(false);
    }
  };

  if (!config) return <div className="min-h-screen bg-[#F8FAFC]" />;

  return (
    <div className="min-h-screen bg-[#F8FAFC]">
      <div className="mx-auto max-w-7xl px-4 py-8 sm:px-6 lg:px-8">
        <div className="mb-8">
          <h1 className="text-4xl font-bold text-[#0B1F3A]">Risk & Gate Controls</h1>
          <p className="text-sm text-slate-600 mt-2">Configure trading guardrails and safety gates</p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-6 mb-8">
          <div className="rounded-xl border border-slate-200 bg-white p-6">
            <h2 className="text-lg font-semibold text-[#0B1F3A] mb-4">Risk</h2>
            <div className="space-y-3">
              <div>
                <label className="text-xs font-semibold text-slate-600 uppercase block mb-1">Risk per Trade (%)</label>
                <input type="number" value={config.riskPerTradePct} onChange={(e) => handleChange("riskPerTradePct", parseFloat(e.target.value))} step="0.01" className="w-full px-3 py-2 border border-slate-300 rounded-lg bg-[#F8FAFC]" />
              </div>
              <div>
                <label className="text-xs font-semibold text-slate-600 uppercase block mb-1">Max Daily Loss (%)</label>
                <input type="number" value={config.maxDailyLossPct} onChange={(e) => handleChange("maxDailyLossPct", parseFloat(e.target.value))} step="0.01" className="w-full px-3 py-2 border border-slate-300 rounded-lg bg-[#F8FAFC]" />
              </div>
              <div>
                <label className="text-xs font-semibold text-slate-600 uppercase block mb-1">Max Drawdown (%)</label>
                <input type="number" value={config.maxDrawdownPct} onChange={(e) => handleChange("maxDrawdownPct", parseFloat(e.target.value))} step="0.01" className="w-full px-3 py-2 border border-slate-300 rounded-lg bg-[#F8FAFC]" />
              </div>
            </div>
          </div>

          <div className="rounded-xl border border-slate-200 bg-white p-6">
            <h2 className="text-lg font-semibold text-[#0B1F3A] mb-4">Market</h2>
            <div className="space-y-3">
              <div>
                <label className="text-xs font-semibold text-slate-600 uppercase block mb-1">Start (UTC)</label>
                <input type="time" value={config.sessionStartUtc} onChange={(e) => handleChange("sessionStartUtc", e.target.value)} className="w-full px-3 py-2 border border-slate-300 rounded-lg bg-[#F8FAFC]" />
              </div>
              <div>
                <label className="text-xs font-semibold text-slate-600 uppercase block mb-1">End (UTC)</label>
                <input type="time" value={config.sessionEndUtc} onChange={(e) => handleChange("sessionEndUtc", e.target.value)} className="w-full px-3 py-2 border border-slate-300 rounded-lg bg-[#F8FAFC]" />
              </div>
              <div>
                <label className="text-xs font-semibold text-slate-600 uppercase block mb-1">Max Spread (pts)</label>
                <input type="number" value={config.maxSpreadPts} onChange={(e) => handleChange("maxSpreadPts", parseFloat(e.target.value))} step="0.1" className="w-full px-3 py-2 border border-slate-300 rounded-lg bg-[#F8FAFC]" />
              </div>
            </div>
          </div>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-6 mb-8">
          <label className="flex items-center gap-3">
            <input type="checkbox" checked={config.allowLiveTrading} onChange={(e) => handleChange("allowLiveTrading", e.target.checked)} className="w-5 h-5" />
            <span className="text-sm font-semibold text-[#0B1F3A]">Enable Live Trading ({config.allowLiveTrading ? "LIVE" : "DEMO"})</span>
          </label>
        </div>

        <div className="flex gap-3">
          <button onClick={handleSave} disabled={saving} className="flex items-center gap-2 px-6 py-2 bg-[#1D4ED8] text-white rounded-lg font-semibold hover:bg-[#0B1F3A]">
            <Save className="h-4 w-4" />
            {saving ? "Saving..." : "Save"}
          </button>
          {msg && <div className={`px-4 py-2 rounded-lg text-sm font-semibold ${msg.startsWith("✓") ? "bg-[#16A34A]/10 text-[#16A34A]" : "bg-[#DC2626]/10 text-[#DC2626]"}`}>{msg}</div>}
        </div>
      </div>
    </div>
  );
}
