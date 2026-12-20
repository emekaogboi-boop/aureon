"use client";

import { useCallback, useEffect, useState } from "react";
import { BotStatusRow, GateState, StrategyControlRow, TradeJournalRow, applyRiskProfile, fetchBotTelemetry, triggerEmergencyStop, updateMasterAlgoEnabled, updateStrategyEnabled } from "@/src/lib/supabase";
import NewsAndInstrumentsPanel from "@/src/components/NewsAndInstrumentsPanel";
import LiveSetupRadarPanel from "@/src/components/LiveSetupRadarPanel";
import { Activity, AlertOctagon, ChevronDown, ChevronUp, Power, RefreshCw, ShieldCheck } from "lucide-react";

const GATE_META: Record<GateState, { label: string; desc: string; badge: string }> = {
  ARMED: { label: "ARMED - CONCURRENT", desc: "Master gate active; all enabled strategies evaluating live ticks", badge: "bg-[#1D4ED8] text-white" },
  PAUSED: { label: "PAUSED", desc: "Master gate disarmed; new entries blocked", badge: "bg-[#64748B] text-white" },
  EMERGENCY_STOP: { label: "EMERGENCY STOP", desc: "All strategies & master gate locked off", badge: "bg-[#DC2626] text-white" },
  DAILY_LOSS_HALT: { label: "DAILY LOSS HALT", desc: "Daily loss circuit breaker reached", badge: "bg-[#DC2626] text-white" },
  MAX_DD_HALT: { label: "MAX DD HALT", desc: "Maximum drawdown circuit breaker reached", badge: "bg-[#DC2626] text-white" },
  STALE_FEED: { label: "STALE FEED", desc: "Heartbeat > 120s old; verify MT5 terminal & bridge", badge: "bg-[#DC2626] text-white" },
};

export default function MobileBotTelemetryPage() {
  const [status, setStatus] = useState<BotStatusRow | null>(null);
  const [controls, setControls] = useState<StrategyControlRow[]>([]);
  const [trades, setTrades] = useState<TradeJournalRow[]>([]);
  const [source, setSource] = useState<"supabase" | "local">("local");
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [emergencyArmed, setEmergencyArmed] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const loadTelemetry = useCallback(async () => {
    try {
      setError(null);
      const data = await fetchBotTelemetry();
      setStatus(data.status);
      setControls(data.controls);
      setTrades(data.trades);
      setSource(data.source);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Telemetry connection unavailable");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadTelemetry();
    const timer = setInterval(loadTelemetry, 15000);
    return () => clearInterval(timer);
  }, [loadTelemetry]);

  const handleMasterToggle = async () => {
    if (!status) return;
    const next = !status.algo_enabled;
    setBusyId("MASTER");
    try {
      await updateMasterAlgoEnabled(next);
      setStatus({ ...status, algo_enabled: next });
      if (next) setEmergencyArmed(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Master toggle failed");
    } finally {
      setBusyId(null);
    }
  };

  const handleEmergencyStop = async () => {
    if (!emergencyArmed) { setEmergencyArmed(true); return; }
    setBusyId("ESTOP");
    try {
      await triggerEmergencyStop();
      setStatus((prev) => (prev ? { ...prev, algo_enabled: false, gate_state: "EMERGENCY_STOP" } : prev));
      setControls((prev) => prev.map((c) => ({ ...c, enabled: false })));
      setEmergencyArmed(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Emergency stop failed");
    } finally {
      setBusyId(null);
    }
  };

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

  const fmtUsd = (v: number) => (v >= 0 ? "+$" : "-$") + Math.abs(v).toFixed(2);
  const heartbeatAgeSec = status?.last_heartbeat_utc ? Math.max(0, Math.floor((Date.now() - new Date(status.last_heartbeat_utc).getTime()) / 1000)) : 0;

  const deriveGate = (): GateState => {
    if (!status) return "PAUSED";
    if (status.gate_state) return status.gate_state;
    const dailyLimit = status.daily_loss_limit_pct ?? 10.0;
    const ddLimit = status.max_dd_limit_pct ?? 0;
    if (status.daily_pnl_pct <= -dailyLimit) return "DAILY_LOSS_HALT";
    if (ddLimit > 0 && status.drawdown_pct >= ddLimit) return "MAX_DD_HALT";
    if (!status.algo_enabled && controls.length > 0 && controls.every((c) => !c.enabled)) return "EMERGENCY_STOP";
    if (!status.algo_enabled) return "PAUSED";
    if (source === "supabase" && heartbeatAgeSec > 120) return "STALE_FEED";
    return "ARMED";
  };

  const gate = deriveGate();
  const gateInfo = GATE_META[gate];
  const isLive = status?.execution_mode === "LIVE";
  const equity = status?.equity ?? 1000;
  const dailyLimitPct = status?.daily_loss_limit_pct ?? 10.0;
  const dailyLossRemUsd = Math.max(0, equity * (dailyLimitPct / 100) - Math.max(0, -(status?.daily_pnl ?? 0)));
  const spreadPts = status?.spread_points ?? 0;
  const enabledCaps = controls.filter((c) => c.enabled).map((c) => c.max_spread_points);
  const activeMaxSpread = enabledCaps.length > 0 ? Math.min(...enabledCaps) : 500;
  const spreadOk = spreadPts <= activeMaxSpread;
  return (
    <div className="min-h-screen bg-[#F8FAFC] text-[#0B1F3A] pb-12">
      <div className="bg-[#0B1F3A] text-[#F8FAFC] px-4 py-5 shadow-sm">
        <div className="mx-auto max-w-2xl flex items-center justify-between">
          <div>
            <div className="flex items-center gap-2"><Activity className="h-5 w-5 text-[#1D4ED8]" /><h1 className="text-xl font-bold tracking-tight">Aureon Bot Telemetry</h1></div>
            <p className="text-xs text-slate-300 mt-1 font-mono">{status?.symbol ?? "XAUUSDm"} &bull; Acct {status?.account_login ?? 486499678} &bull; {source === "supabase" ? "Cloud (" + heartbeatAgeSec + "s ago)" : "Local Node"}</p>
          </div>
          <div className="flex items-center gap-2">
            <span className={"px-2.5 py-1 rounded text-xs font-mono font-bold " + (isLive ? "bg-[#DC2626] text-white" : "bg-[#1D4ED8] text-white")}>{isLive ? "LIVE ACCOUNT" : status?.execution_mode === "DEMO" ? "DEMO ACCOUNT" : "BACKTEST"}</span>
            <button onClick={loadTelemetry} aria-label="Refresh telemetry" className="p-2 rounded-lg bg-white/10 hover:bg-white/20 text-[#F8FAFC]"><RefreshCw className={"h-4 w-4 " + (loading ? "animate-spin" : "")} /></button>
          </div>
        </div>
      </div>

      <div className="mx-auto max-w-2xl px-4 pt-5 space-y-5">
        {error && <div className="rounded-xl border border-[#DC2626]/30 bg-red-50 px-4 py-3 text-xs text-[#DC2626] font-mono">{error}</div>}

        <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <div className="flex items-center gap-2"><span className="text-xs font-semibold uppercase text-slate-500">Master Execution Gate</span><span className={"px-2 py-0.5 rounded text-[11px] font-mono font-bold " + gateInfo.badge}>{gateInfo.label}</span></div>
              <div className="text-xs text-slate-600 mt-1">{gateInfo.desc}</div>
            </div>
            <div className="flex items-center gap-2">
              <button onClick={handleMasterToggle} disabled={busyId === "MASTER" || !status} className={"px-3.5 py-2 rounded-lg text-xs font-semibold text-white flex items-center gap-1.5 " + (status?.algo_enabled ? "bg-[#64748B] hover:bg-slate-600" : "bg-[#1D4ED8] hover:bg-blue-700")}><Power className="h-3.5 w-3.5" />{status?.algo_enabled ? "DISARM" : "ARM GATE"}</button>
              <button onClick={handleEmergencyStop} disabled={busyId === "ESTOP" || !status} onBlur={() => setEmergencyArmed(false)} className="px-3.5 py-2 rounded-lg text-xs font-bold text-white bg-[#DC2626] hover:bg-red-700 flex items-center gap-1.5"><AlertOctagon className="h-3.5 w-3.5" />{emergencyArmed ? "CONFIRM HALT" : "E-STOP"}</button>
            </div>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-3 border-t border-slate-100">
            <div><div className="text-[11px] uppercase text-slate-500">Equity</div><div className="font-mono font-bold text-base">${equity.toFixed(2)}</div></div>
            <div><div className="text-[11px] uppercase text-slate-500">Daily P&amp;L</div><div className={"font-mono font-bold text-base " + ((status?.daily_pnl ?? 0) >= 0 ? "text-[#16A34A]" : "text-[#DC2626]")}>{fmtUsd(status?.daily_pnl ?? 0)}</div></div>
            <div><div className="text-[11px] uppercase text-slate-500">Daily Loss Left</div><div className="font-mono font-bold text-base">${dailyLossRemUsd.toFixed(2)} ({dailyLimitPct}%)</div></div>
            <div><div className="text-[11px] uppercase text-slate-500">Open Risk / DD</div><div className="font-mono font-bold text-base">{(status?.open_risk_pct ?? 0).toFixed(2)}% / {(status?.drawdown_pct ?? 0).toFixed(2)}%</div></div>
          </div>

          <div className="rounded-lg bg-[#F8FAFC] border border-slate-200/80 px-3 py-2 flex items-center justify-between text-xs font-mono">
            <div><span className="text-slate-500">Spread:</span> <span className="font-bold text-[#0B1F3A]">{spreadPts} pts</span> <span className="text-slate-500">(${(spreadPts * 0.01).toFixed(2)})</span></div>
            <div className="flex items-center gap-2"><span className="text-slate-500">Max {activeMaxSpread} pts</span><span className={"px-2 py-0.5 rounded text-[10px] font-bold " + (spreadOk ? "bg-[#16A34A]/15 text-[#16A34A]" : "bg-[#DC2626]/15 text-[#DC2626]")}>{spreadOk ? "SPREAD OK" : "SPREAD BLOCKED"}</span></div>
          </div>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
          <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
            <h2 className="text-sm font-bold uppercase tracking-wide flex items-center gap-1.5"><ShieldCheck className="h-4 w-4 text-[#1D4ED8]" />Strategy Controls</h2>
            <div className="flex items-center gap-1.5">
              <button type="button" onClick={() => handleProfileSwitch("PERSONAL_LIVE")} disabled={busyId !== null} className={"px-2.5 py-1 rounded text-[11px] font-mono font-semibold " + ((controls[0]?.risk_per_trade_pct ?? 1.0) >= 0.9 ? "bg-[#1D4ED8] text-white" : "bg-slate-100 text-slate-600")}>Std 1.0%</button>
              <button type="button" onClick={() => handleProfileSwitch("PROP_FIRM")} disabled={busyId !== null} className={"px-2.5 py-1 rounded text-[11px] font-mono font-semibold " + ((controls[0]?.risk_per_trade_pct ?? 1.0) < 0.9 ? "bg-[#0B1F3A] text-white" : "bg-slate-100 text-slate-600")}>Prop 0.5%</button>
            </div>
          </div>
          <div className="space-y-2.5">
            {controls.map((c) => {
              const isOpen = expandedId === c.strategy_id;
              const stratTrades = trades.filter((t) => t.strategy_id === c.strategy_id);
              return (
                <div key={c.strategy_id} className="rounded-lg border border-slate-100 bg-[#F8FAFC] px-3 py-2.5">
                  <div className="flex items-center justify-between">
                    <button type="button" onClick={() => setExpandedId(isOpen ? null : c.strategy_id)} className="text-left pr-2 flex items-center gap-1.5">
                      {isOpen ? <ChevronUp className="h-4 w-4 text-slate-400" /> : <ChevronDown className="h-4 w-4 text-slate-400" />}
                      <div><div className="text-xs font-bold">{c.display_name}</div><div className="text-[11px] text-slate-500 font-mono">Risk {Number(c.risk_per_trade_pct).toFixed(2)}% &bull; Max {c.max_trades_per_day}/day &bull; {c.max_spread_points} pts</div></div>
                    </button>
                    <button onClick={() => handleStrategyToggle(c)} disabled={busyId === c.strategy_id} className={"px-3 py-1.5 rounded-md text-xs font-semibold text-white min-w-[68px] " + (c.enabled ? "bg-[#1D4ED8]" : "bg-[#64748B]")}>{c.enabled ? "ACTIVE" : "OFF"}</button>
                  </div>
                  {isOpen && (
                    <div className="mt-2.5 pt-2 border-t border-slate-200/70 grid grid-cols-3 gap-2 text-[11px] font-mono text-slate-600">
                      <div><span className="text-slate-400 block">Window</span>00:00-23:59 UTC</div>
                      <div><span className="text-slate-400 block">Spread Cap</span>{c.max_spread_points} pts (${(c.max_spread_points * 0.01).toFixed(2)})</div>
                      <div><span className="text-slate-400 block">Journal Count</span>{stratTrades.length} trades</div>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>

        <LiveSetupRadarPanel />

        <NewsAndInstrumentsPanel trades={trades} />

        <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
          <div className="flex items-center justify-between mb-3"><h2 className="text-sm font-bold uppercase tracking-wide">Recent Trade Journal ({trades.length})</h2>{isLive && <span className="text-[10px] font-mono font-bold px-2 py-0.5 rounded bg-[#DC2626]/10 text-[#DC2626]">Live Capital</span>}</div>
          {trades.length === 0 ? <p className="text-xs text-slate-500">No executed trades recorded yet.</p> : (
            <div className="space-y-2">
              {trades.map((t) => (
                <div key={t.id} className="flex items-center justify-between rounded-lg border border-slate-100 px-3 py-2 text-xs">
                  <div>
                    <div className="flex items-center gap-1.5 font-bold"><span className={"px-1.5 py-0.5 rounded text-[10px] text-white " + (t.direction === "LONG" ? "bg-[#16A34A]" : "bg-[#DC2626]")}>{t.direction}</span><span className="font-mono">{t.strategy_id.replace("STRAT_", "S")}</span>{t.breakeven_armed && <span className="px-1.5 py-0.5 rounded bg-[#1D4ED8]/10 text-[#1D4ED8] text-[10px] font-mono">BE</span>}</div>
                    <div className="text-[11px] text-slate-500 font-mono mt-0.5">Entry {Number(t.entry_price).toFixed(2)} &rarr; {t.exit_price != null ? Number(t.exit_price).toFixed(2) : "TP " + Number(t.take_profit).toFixed(2)}</div>
                  </div>
                  <div className="text-right font-mono"><div className={"font-bold " + (Number(t.pnl_r) >= 0 ? "text-[#16A34A]" : "text-[#DC2626]")}>{Number(t.pnl_r) >= 0 ? "+" : ""}{Number(t.pnl_r).toFixed(2)}R</div><div className="text-[11px] text-slate-500">{fmtUsd(Number(t.pnl))}</div></div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    
      </div>
  );
}
