"use client";

import { useCallback, useEffect, useState } from "react";
import { BotStatusRow, StrategyControlRow, TradeJournalRow, applyRiskProfile, fetchBotTelemetry, updateStrategyEnabled } from "@/src/lib/supabase";
import StrategyControlsPanel from "@/src/components/StrategyControlsPanel";
import NewsAndInstrumentsPanel from "@/src/components/NewsAndInstrumentsPanel";
import { RefreshCw, ShieldCheck } from "lucide-react";

export default function CommandCenterPage() {
  const [status, setStatus] = useState<BotStatusRow | null>(null);
  const [controls, setControls] = useState<StrategyControlRow[]>([]);
  const [trades, setTrades] = useState<TradeJournalRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const loadData = useCallback(async () => {
    try {
      setError(null);
      const data = await fetchBotTelemetry();
      setStatus(data.status);
      setControls(data.controls);
      setTrades(data.trades);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Telemetry unavailable");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadData();
    const timer = setInterval(loadData, 15000);
    return () => clearInterval(timer);
  }, [loadData]);

  const handleStrategyToggle = async (row: StrategyControlRow) => {
    const next = !row.enabled;
    setBusyId(row.strategy_id);
    try {
      await updateStrategyEnabled(row.strategy_id, next);
      setControls((prev) => prev.map((c) => (c.strategy_id === row.strategy_id ? { ...c, enabled: next } : c)));
    } catch (err) {
      setError(err instanceof Error ? err.message : "Strategy toggle failed");
    } finally {
      setBusyId(null);
    }
  };

  const handleProfileSwitch = async (profile: "PERSONAL_LIVE" | "PROP_FIRM") => {
    const nextRisk = profile === "PROP_FIRM" ? 0.5 : 1.0;
    const nextDailyPct = profile === "PROP_FIRM" ? 1.5 : 10.0;
    setBusyId(profile);
    try {
      await applyRiskProfile(profile);
      setControls((prev) => prev.map((c) => ({ ...c, risk_per_trade_pct: nextRisk })));
      setStatus((prev) => (prev ? { ...prev, risk_profile: profile, daily_loss_limit_pct: nextDailyPct } : prev));
    } catch (err) {
      setError(err instanceof Error ? err.message : "Profile switch failed");
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="min-h-screen bg-[#F8FAFC] text-[#0B1F3A] pb-24 md:pb-12">
      <div className="bg-[#0B1F3A] text-[#F8FAFC] px-4 py-5 shadow-sm">
        <div className="mx-auto max-w-5xl flex items-center justify-between">
          <div>
            <div className="flex items-center gap-2">
              <ShieldCheck className="h-5 w-5 text-[#1D4ED8]" />
              <h1 className="text-xl font-bold tracking-tight">Command Center</h1>
            </div>
            <p className="text-xs text-slate-300 mt-1 font-mono">
              Strategy Controls &bull; News Guard &bull; Active Demo Instruments
            </p>
          </div>
          <button onClick={loadData} aria-label="Refresh command center" className="p-2 rounded-lg bg-white/10 hover:bg-white/20 text-[#F8FAFC]">
            <RefreshCw className={"h-4 w-4 " + (loading ? "animate-spin" : "")} />
          </button>
        </div>
      </div>

      <div className="mx-auto max-w-5xl px-4 pt-5 space-y-5">
        {error && <div className="rounded-xl border border-[#DC2626]/30 bg-red-50 px-4 py-3 text-xs text-[#DC2626] font-mono">{error}</div>}
        <StrategyControlsPanel
          controls={controls}
          trades={trades}
          busyId={busyId}
          onToggleStrategy={handleStrategyToggle}
          onSwitchProfile={handleProfileSwitch}
        />
        <NewsAndInstrumentsPanel trades={trades} />
      </div>
    </div>
  );
}
