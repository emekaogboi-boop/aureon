"use client";

import { useCallback, useEffect, useState } from "react";
import { BotStatusRow, GateState, StrategyControlRow, fetchBotTelemetry, triggerEmergencyStop, updateMasterAlgoEnabled } from "@/src/lib/supabase";
import LiveSetupRadarPanel from "@/src/components/LiveSetupRadarPanel";
import { Activity, AlertOctagon, Power, RefreshCw } from "lucide-react";

const GATE_META: Record<GateState, { label: string; desc: string; badge: string }> = {
  ARMED: { label: "ARMED - CONCURRENT", desc: "Master gate active; all enabled strategies evaluating live ticks", badge: "bg-[#1D4ED8] text-white" },
  PAUSED: { label: "PAUSED", desc: "Master gate disarmed; new entries blocked", badge: "bg-[#64748B] text-white" },
  EMERGENCY_STOP: { label: "EMERGENCY STOP", desc: "All strategies & master gate locked off", badge: "bg-[#DC2626] text-white" },
  DAILY_LOSS_HALT: { label: "DAILY LOSS HALT", desc: "Daily loss circuit breaker reached", badge: "bg-[#DC2626] text-white" },
  MAX_DD_HALT: { label: "MAX DD HALT", desc: "Maximum drawdown circuit breaker reached", badge: "bg-[#DC2626] text-white" },
  STALE_FEED: { label: "STALE FEED", desc: "Heartbeat > 120s old; verify MT5 terminal & bridge", badge: "bg-[#DC2626] text-white" },
};

export default function HomeLiveRadarPage() {
  const [status, setStatus] = useState<BotStatusRow | null>(null);
  const [controls, setControls] = useState<StrategyControlRow[]>([]);
  const [source, setSource] = useState<"supabase" | "local">("local");
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [emergencyArmed, setEmergencyArmed] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [profiles, setProfiles] = useState<{ id: string; label: string; mt5_login: number }[]>([
    { id: "exness_demo_primary", label: "Exness Demo", mt5_login: 486499678 },
    { id: "prop_eval_100k", label: "Prop", mt5_login: 0 },
  ]);
  const [selectedProfileId, setSelectedProfileId] = useState<string>(() => (typeof window !== "undefined" ? window.localStorage.getItem("aureon_selected_profile_id") || "exness_demo_primary" : "exness_demo_primary"));

  useEffect(() => {
    fetch("/api/account-profiles", { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (d?.profiles?.length) setProfiles(d.profiles);
      })
      .catch(() => {});
  }, []);

  const loadTelemetry = useCallback(async () => {
    try {
      setError(null);
      const data = await fetchBotTelemetry(selectedProfileId);
      setStatus(data.status);
      setControls(data.controls);
      setSource(data.source);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Telemetry connection unavailable");
    } finally {
      setLoading(false);
    }
  }, [selectedProfileId]);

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
      await updateMasterAlgoEnabled(next, selectedProfileId);
      setStatus({ ...status, algo_enabled: next, gate_state: next ? "ARMED" : "PAUSED" });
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
      await triggerEmergencyStop(selectedProfileId);
      setStatus((prev) => (prev ? { ...prev, algo_enabled: false, gate_state: "EMERGENCY_STOP" } : prev));
      setEmergencyArmed(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Emergency stop failed");
    } finally {
      setBusyId(null);
    }
  };

  const fmtUsd = (v: number) => (v >= 0 ? "+$" : "-$") + Math.abs(v).toFixed(2);
  const heartbeatAgeSec = status?.last_heartbeat_utc ? Math.max(0, Math.floor((Date.now() - new Date(status.last_heartbeat_utc).getTime()) / 1000)) : 0;

  const deriveGate = (): GateState => {
    if (!status) return "PAUSED";
    if (status.gate_state) return status.gate_state;
    if (!status.algo_enabled) return status.gate_state === "EMERGENCY_STOP" ? "EMERGENCY_STOP" : "PAUSED";
    if (source === "supabase" && heartbeatAgeSec > 120) return "STALE_FEED";
    return "ARMED";
  };

  const gate = deriveGate();
  const gateInfo = GATE_META[gate];
  const equity = status?.equity ?? 1000;
  const dailyLimitPct = status?.daily_loss_limit_pct ?? 10.0;
  const dailyLossRemUsd = Math.max(0, equity * (dailyLimitPct / 100) - Math.max(0, -(status?.daily_pnl ?? 0)));
  const spreadPts = status?.spread_points ?? 0;
  const enabledCaps = controls.filter((c) => c.enabled).map((c) => c.max_spread_points);
  const activeMaxSpread = enabledCaps.length > 0 ? Math.min(...enabledCaps) : 500;
  const spreadOk = spreadPts <= activeMaxSpread;

  return (
    <div className="min-h-screen bg-[#F8FAFC] text-[#0B1F3A] pb-12">
      <div className="bg-white border-b border-slate-200 px-4 py-3.5">
        <div className="mx-auto max-w-4xl flex items-center justify-between gap-3">
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <span className={"w-2 h-2 rounded-full shrink-0 " + (heartbeatAgeSec <= 120 ? "bg-[#16A34A]" : "bg-[#DC2626]")} />
              <h1 className="text-base sm:text-lg font-bold tracking-tight text-[#0B1F3A] truncate">Execution &amp; Radar Telemetry</h1>
            </div>
            <p className="text-[11px] text-[#64748B] mt-0.5 font-mono truncate">
              MT5 #{status?.account_login ?? 486499678} &bull; {source === "supabase" ? "Synced " + heartbeatAgeSec + "s ago" : "Local Node"}
            </p>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button onClick={loadTelemetry} aria-label="Refresh telemetry" className="p-2 rounded-lg border border-slate-200 bg-[#F8FAFC] hover:bg-slate-100 text-[#0B1F3A]">
              <RefreshCw className={"h-3.5 w-3.5 " + (loading ? "animate-spin" : "")} />
            </button>
          </div>
        </div>
      </div>

      <div className="mx-auto max-w-4xl px-4 pt-5 space-y-5">
        <div className="grid grid-cols-2 sm:flex sm:flex-wrap items-center gap-1.5">
          {profiles.map((prof) => {
            const active = prof.id === selectedProfileId;
            return (
              <button
                key={prof.id}
                type="button"
                onClick={() => { setLoading(true); setSelectedProfileId(prof.id); if (typeof window !== "undefined") window.localStorage.setItem("aureon_selected_profile_id", prof.id); }}
                className={"w-full sm:w-auto justify-center px-2.5 sm:px-3 py-1.5 rounded-lg text-xs font-semibold border transition-colors flex items-center gap-1.5 truncate " + (active ? "bg-[#0B1F3A] text-white border-[#0B1F3A] shadow-sm" : "bg-white text-[#64748B] border-slate-200 hover:border-slate-300")}
              >
                <span className={"w-1.5 h-1.5 rounded-full " + (active ? "bg-[#16A34A]" : "bg-slate-300")} />
                <span>{prof.label}</span>
                {prof.mt5_login > 0 && <span className="font-mono text-[10px] opacity-75">#{prof.mt5_login}</span>}
              </button>
            );
          })}
        </div>
        {error && <div className="rounded-xl border border-[#DC2626]/30 bg-red-50 px-4 py-3 text-xs text-[#DC2626] font-mono">{error}</div>}

        <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <div className="flex items-center gap-2"><span className="text-xs font-semibold uppercase text-slate-500">Master Execution Gate</span><span className={"px-2 py-0.5 rounded text-[11px] font-mono font-bold " + gateInfo.badge}>{gateInfo.label}</span></div>
              <div className="text-xs text-slate-600 mt-1">{gateInfo.desc}</div>
            </div>
            <div className="w-full sm:w-auto grid grid-cols-2 gap-2 rounded-xl border border-slate-200 bg-[#F8FAFC] p-1.5">
              <button
                onClick={handleMasterToggle}
                disabled={busyId === "MASTER" || !status}
                className={"w-full justify-center px-3.5 py-2 rounded-lg text-xs font-bold tracking-wide transition-all shadow-sm flex items-center gap-2 " + (status?.algo_enabled ? "bg-[#0B1F3A] text-white hover:bg-slate-800 border border-slate-700" : "bg-[#1D4ED8] text-white hover:bg-blue-700")}
              >
                <span className={"w-2 h-2 rounded-full shrink-0 " + (status?.algo_enabled ? "bg-[#16A34A] animate-pulse" : "bg-slate-400")} />
                <Power className="h-3.5 w-3.5 shrink-0" />
                <span>{status?.algo_enabled ? "DISARM GATE" : "ARM GATE"}</span>
              </button>
              <button
                onClick={handleEmergencyStop}
                disabled={busyId === "ESTOP" || !status}
                onBlur={() => setEmergencyArmed(false)}
                className={"w-full justify-center px-3.5 py-2 rounded-lg text-xs font-mono font-bold tracking-wider transition-all flex items-center gap-1.5 border " + (emergencyArmed ? "bg-[#DC2626] text-white border-[#DC2626] shadow-md animate-pulse" : "bg-red-50 text-[#DC2626] border-[#DC2626]/30 hover:bg-[#DC2626] hover:text-white")}
              >
                <AlertOctagon className="h-3.5 w-3.5 shrink-0" />
                <span>{emergencyArmed ? "CONFIRM HALT" : "E-STOP"}</span>
              </button>
            </div>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 pt-3 border-t border-slate-100">
            <div className="rounded-lg bg-[#F8FAFC] border border-slate-100 px-2.5 py-2 text-center"><div className="text-[10px] uppercase tracking-wider text-slate-500">Equity</div><div className="font-mono font-bold text-sm sm:text-base mt-0.5">${equity.toFixed(2)}</div></div>
            <div className="rounded-lg bg-[#F8FAFC] border border-slate-100 px-2.5 py-2 text-center"><div className="text-[10px] uppercase tracking-wider text-slate-500">Daily P&amp;L</div><div className={"font-mono font-bold text-sm sm:text-base mt-0.5 " + ((status?.daily_pnl ?? 0) >= 0 ? "text-[#16A34A]" : "text-[#DC2626]")}>{fmtUsd(status?.daily_pnl ?? 0)}</div></div>
            <div className="rounded-lg bg-[#F8FAFC] border border-slate-100 px-2.5 py-2 text-center"><div className="text-[10px] uppercase tracking-wider text-slate-500">Daily Loss Left</div><div className="font-mono font-bold text-sm sm:text-base mt-0.5">${dailyLossRemUsd.toFixed(2)} ({dailyLimitPct}%)</div></div>
            <div className="rounded-lg bg-[#F8FAFC] border border-slate-100 px-2.5 py-2 text-center"><div className="text-[10px] uppercase tracking-wider text-slate-500">Open Risk / DD</div><div className="font-mono font-bold text-sm sm:text-base mt-0.5">{(status?.open_risk_pct ?? 0).toFixed(2)}% / {(status?.drawdown_pct ?? 0).toFixed(2)}%</div></div>
          </div>

          <div className="rounded-lg bg-[#F8FAFC] border border-slate-200/80 px-3 py-2 flex items-center justify-between text-xs font-mono">
            <div><span className="text-slate-500">Spread:</span> <span className="font-bold text-[#0B1F3A]">{spreadPts} pts</span></div>
            <div className="flex items-center gap-2"><span className="text-slate-500">Max {activeMaxSpread} pts</span><span className={"px-2 py-0.5 rounded text-[10px] font-bold " + (spreadOk ? "bg-[#16A34A]/15 text-[#16A34A]" : "bg-[#DC2626]/15 text-[#DC2626]")}>{spreadOk ? "SPREAD OK" : "SPREAD BLOCKED"}</span></div>
          </div>
        </div>

        <LiveSetupRadarPanel profileId={selectedProfileId} />
      </div>
    </div>
  );
}


